package pl.pjatk.plan.demo

import android.app.Application
import android.content.Context
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.update
import java.time.Instant
import java.time.LocalDate

data class AccountUi(val snapshot: AccountSnapshot = AccountSnapshot(), val busy: Boolean = true,
    val message: String = "Wczytywanie danych…", val emptyOffered: Boolean = false, val storageError: Boolean = false,
    val initializing: Boolean = false, val logoutInProgress: Boolean = false, val demo: Boolean = false,
    val loginFlow: Boolean = false, val lecturersBeforeVerification: Map<String, String> = emptyMap())

internal fun AccountUi.planLessons(): List<Lesson> {
    val lessons = snapshot.events.flatMap { it.lessons() }.sortedBy { it.begins() }
    val pending = snapshot.lecturerVerification?.pendingCodes.orEmpty()
    if (pending.isEmpty()) return lessons
    val waitingDays = lessons.filter { it.subjectCode in pending }.map { it.date }.toSet()
    return lessons.map { lesson ->
        if (lesson.date in waitingDays) lesson.copy(lecturer = lecturersBeforeVerification[lesson.subjectCode].orEmpty())
        else lesson
    }
}

class AccountViewModel internal constructor(application: Application,
    private val repositoryFactory: () -> AccountRepository,
    private val now: () -> Instant = Instant::now) : AndroidViewModel(application) {
    constructor(application: Application) : this(application, {
        val backoff = PortalBackoff(application.getSharedPreferences("portal-backoff", Context.MODE_PRIVATE))
        AccountRepository(EncryptedSnapshotStore(application), factory = { PjatkClient(savedCookies = it, backoff = backoff) })
    })
    private val mutable = MutableStateFlow(AccountUi(initializing = true))
    val ui = mutable.asStateFlow()
    private val appearanceReset = MutableStateFlow(0)
    val appearanceRevision = appearanceReset.asStateFlow()
    private var repository: AccountRepository? = null
    private var job: Job? = null
    private var lecturerJob: Job? = null
    @Volatile private var showLecturers = AppearanceStore(application).load().showLecturers
    private data class PortalRetry(val untilMillis: Long, val lecturers: Boolean, val run: () -> Unit)
    private val portalRetry = MutableStateFlow<PortalRetry?>(null)
    private var portalRetryUsed = false
    private var lecturersRequestedDuringImport = false

    internal suspend fun retryPortalWhileVisible() {
        portalRetry.collectLatest { retry ->
            retry ?: return@collectLatest
            while (true) {
                val wait = retry.untilMillis - System.currentTimeMillis()
                if (wait <= 0) break
                delay(wait.coerceAtMost(60_000))
            }
            if (portalRetryUsed || portalRetry.value !== retry) return@collectLatest
            val current = mutable.value
            if (current.demo || current.busy || current.loginFlow || current.snapshot.logoutPending || retry.lecturers && !showLecturers)
                return@collectLatest
            portalRetry.value = null
            portalRetryUsed = true
            retry.run()
        }
    }

    private fun queuePortalRetry(error: PortalPaused, lecturers: Boolean = false, action: () -> Unit) {
        if (!portalRetryUsed) portalRetry.value = PortalRetry(error.untilMillis, lecturers, action)
    }

    internal fun setShowLecturers(enabled: Boolean) {
        if (showLecturers == enabled || mutable.value.demo) return
        showLecturers = enabled
        val repo = repository ?: return
        lecturersRequestedDuringImport = enabled && mutable.value.busy
        if (!enabled) {
            if (portalRetry.value?.lecturers == true) portalRetry.value = null
            lecturerJob?.cancel()
            repo.cancelLecturers()
        } else {
            // An explicit choice can schedule one deferred attempt after a current pause.
            portalRetryUsed = false
            startLecturers(repo, generation)
        }
    }
    @Volatile private var visibleDay: LocalDate? = null
    fun prioritizeLecturers(day: LocalDate) {
        if (mutable.value.demo) return
        visibleDay = day
    }
    @Volatile private var generation = 0
    init { load() }
    fun enterDemo() {
        val current = mutable.value
        if (current.busy || current.initializing || current.storageError || current.logoutInProgress || current.demo ||
            current.snapshot.username != null || current.snapshot.logoutPending || repository == null) return
        mutable.value = AccountUi(demoPlan(), false, "Przykładowe dane. Bez połączenia z uczelnią", demo = true)
    }
    fun exitDemo() {
        if (!mutable.value.demo) return
        visibleDay = null
        mutable.value = AccountUi(repository?.snapshot() ?: AccountSnapshot(), false, "")
    }
    fun load() {
        if (repository != null || job?.isActive == true) return
        job = viewModelScope.launch {
            mutable.value = AccountUi(initializing = true)
            try {
                val repo = withContext(Dispatchers.IO) { repositoryFactory() }
                repository = repo
                val saved = repo.snapshot()
                mutable.value = AccountUi(saved, false, if (saved.username != null && !saved.logoutPending &&
                    !saved.hasRememberedPassword && (saved.needsLogin || saved.cookies.isEmpty()))
                    "Zaloguj się ponownie, aby odświeżyć plan" else "", lecturersBeforeVerification = saved.lecturerByCode)
                // The read is complete. refresh() must not cancel its own loader coroutine.
                job = null
                if (!refreshOnOpen()) startLecturers(repo, generation)
            } catch (cancelled: CancellationException) { throw cancelled }
            catch (_: Exception) {
                mutable.value = AccountUi(busy = false, storageError = true,
                    message = "Nie można odczytać zaszyfrowanego zapisu. Dane zachowano. Spróbuj ponownie lub sprawdź pamięć aplikacji w ustawieniach Androida.")
            }
        }
    }
    internal fun refreshOnOpen(): Boolean {
        val current = mutable.value
        val saved = current.snapshot
        if (current.busy || current.demo || current.loginFlow || saved.username == null || saved.logoutPending ||
            (!saved.hasRememberedPassword && (saved.needsLogin || saved.cookies.isEmpty())) ||
            portalRetry.value?.lecturers == false) return false

        val today = now().atZone(Warsaw).toLocalDate()
        if (saved.syncedAt?.atZone(Warsaw)?.toLocalDate() == today) return false
        refreshPlan(allowEmpty = false, automatic = true)
        return true
    }

    private fun startLecturers(repo: AccountRepository, token: Int) {
        val current = mutable.value
        if (!showLecturers || token != generation || current.busy || current.demo || current.loginFlow ||
            current.snapshot.username == null || current.snapshot.logoutPending || current.snapshot.events.isEmpty() ||
            portalRetry.value != null) return
        val previousJob = lecturerJob
        lecturerJob = viewModelScope.launch {
            previousJob?.join()
            val run = this
            fun allowed() = run.isActive && showLecturers && token == generation
            if (!allowed()) return@launch
            try {
                val starting = withContext(Dispatchers.IO) { repo.snapshot() }
                val previousNames = starting.lecturerByCode
                fun publish(saved: AccountSnapshot) {
                    mutable.update { ui ->
                        if (allowed() && !ui.busy) ui.copy(snapshot = saved,
                            lecturersBeforeVerification = previousNames) else ui
                    }
                }
                publish(starting)
                val enriched = withContext(Dispatchers.IO) {
                    repo.enrichSavedLecturers(priorityDay = { visibleDay }, isAllowed = ::allowed, onSaved = ::publish)
                }
                publish(enriched)
            } catch (cancelled: CancellationException) { throw cancelled }
            catch (e: PortalPaused) {
                if (allowed() && !mutable.value.busy) {
                    mutable.update { it.copy(message = accountFailureMessage(e)) }
                    queuePortalRetry(e, lecturers = true) {
                        mutable.update { it.copy(message = "") }
                        startLecturers(repo, token)
                    }
                }
            }
            catch (_: Exception) { /* Core plan and previous checkpoints remain available. */ }
        }
    }
    private fun operation(message: String, success: String = "", clearUi: Boolean = false, fetchLecturers: Boolean = false,
        checkSavedPlanOnFailure: Boolean = false, logoutTransition: Boolean = false, loginFlow: Boolean = false,
        retryAfterPause: (() -> Unit)? = null,
        action: (AccountRepository) -> Unit) {
        val repo = repository ?: return
        if (mutable.value.demo) return // no repository/network/write operations from a demo action
        portalRetry.value = null
        generation++
        val token = generation
        val previousLecturers = lecturerJob
        val previousOperation = job
        lecturerJob?.cancel()
        job?.cancel()
        mutable.update { current ->
            if (clearUi) AccountUi(AccountSnapshot(logoutPending = true), true, message, logoutInProgress = logoutTransition)
            else current.copy(busy = true, message = message, emptyOffered = false, logoutInProgress = logoutTransition, loginFlow = loginFlow)
        }
        job = viewModelScope.launch {
            var failure: Exception? = null
            try {
                // A background checkpoint may be flushing disk; don't wait for its lock on the UI thread.
                withContext(Dispatchers.IO) { repo.cancel() }
                previousLecturers?.join() // do not interleave ASP.NET form postbacks with a new export
                previousOperation?.join()
                withContext(Dispatchers.IO) { ensureActive(); action(repo) }
            } catch (e: CancellationException) { return@launch }
            catch (e: Exception) { failure = e }
            if (token != generation) return@launch
            val saved = repo.snapshot()
            mutable.value = AccountUi(saved, false,
                failure?.let(::accountFailureMessage) ?: success, failure is EmptyCalendar,
                loginFlow = loginFlow && failure != null, lecturersBeforeVerification = saved.lecturerByCode)
            if (failure is PortalPaused && retryAfterPause != null) queuePortalRetry(failure, action = retryAfterPause)
            val requested = lecturersRequestedDuringImport
            lecturersRequestedDuringImport = false
            if (fetchLecturers && (failure == null || (checkSavedPlanOnFailure || requested) && failure !is PortalPaused))
                startLecturers(repo, token)
        }
    }
    fun login(username: String, password: String, rememberPassword: Boolean) = operation("Logowanie i pobieranie planu…", fetchLecturers = true, loginFlow = true) {
        it.login(username, password, rememberPassword, forceLecturers = showLecturers)
    }
    fun refresh(allowEmpty: Boolean = false) = refreshPlan(allowEmpty, automatic = false)
    private fun refreshPlan(allowEmpty: Boolean, automatic: Boolean) {
        operation("Pobieranie planu…", fetchLecturers = true,
            checkSavedPlanOnFailure = automatic, retryAfterPause = { refreshPlan(allowEmpty, automatic) }) {
            it.refresh(allowEmpty, forceLecturers = !automatic && showLecturers)
        }
    }
    fun logout() = operation("Usuwanie danych i wylogowanie…", "Wylogowano. Dane konta i plan usunięto.", clearUi = true, logoutTransition = true) { repo ->
        repo.logout {
            AppearanceStore(getApplication()).clear()
            showLecturers = false
            appearanceReset.value += 1
        }
    }
    fun retryLogout() = operation("Ponawianie wylogowania…", "Dokończono wylogowanie z serwera.", logoutTransition = true) { it.retryLogout() }
    fun forgetPassword() = operation("Usuwanie zapamiętanego hasła…", "Usunięto zapamiętane hasło. Plan i bieżąca sesja pozostają dostępne.", fetchLecturers = true) { it.forgetPassword() }
    fun forgetWarning() = operation("", "Usunięto ostrzeżenie. Wylogowanie z serwera pozostaje niepotwierdzone.") { it.forgetLogoutWarning() }
    override fun onCleared() { lecturerJob?.cancel(); repository?.cancel(); super.onCleared() }
}
