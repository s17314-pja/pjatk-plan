package pl.pjatk.plan.demo

import java.time.Duration
import java.time.Instant
import java.time.LocalDate
import java.util.concurrent.CancellationException

data class AccountSnapshot(
    val username: String? = null,
    val events: List<CalendarEvent> = emptyList(),
    val cookies: List<String> = emptyList(),
    val syncedAt: Instant? = null,
    val needsLogin: Boolean = false,
    val logoutPending: Boolean = false,
    val logoutDeadline: Instant? = null,
    val hasRememberedPassword: Boolean = false,
    val lecturerByCode: Map<String, String> = emptyMap(),
    val lecturerVerification: LecturerVerification? = null,
)
interface SnapshotStore {
    fun read(): AccountSnapshot
    fun write(snapshot: AccountSnapshot)
    fun readRememberedPassword(username: String): String? = null
    fun writeWithPassword(snapshot: AccountSnapshot, password: String?) {
        check(password == null && !snapshot.hasRememberedPassword)
        write(snapshot)
    }
}

/** Every operation uses an isolated cookie jar. A stale response can never restore another session. */
class AccountRepository(private val store: SnapshotStore,
    private val factory: (List<String>) -> PortalSession = { PjatkClient(savedCookies = it) },
    private val now: () -> Instant = Instant::now) {
    private val lock = Any()
    private var generation = 0L
    private var active: PortalSession? = null
    @Volatile private var activeLecturers: PortalSession? = null
    private var lecturerPlanHtml: String? = null
    private var state = store.read().let { saved ->
        if (saved.logoutPending && saved.logoutDeadline?.isAfter(now()) != true && saved.cookies.isNotEmpty()) {
            saved.copy(cookies = emptyList()).also(store::write)
        } else {
            val migrated = saved.migrateLecturers()
            if (migrated != saved) {
                try { store.write(migrated) }
                catch (_: Exception) { /* Keep the migrated plan usable offline and retry on the next save. */ }
            }
            migrated
        }
    }
    fun snapshot(): AccountSnapshot = synchronized(lock) { state.copy() }
    private data class Operation(val generation: Long, val client: PortalSession)
    private fun begin(cookies: List<String>): Operation {
        active?.cancel()
        lecturerPlanHtml = null
        generation++
        return Operation(generation, factory(cookies)).also { active = it.client }
    }
    private fun commit(op: Operation, beforeWrite: () -> Unit = {}, change: (AccountSnapshot) -> AccountSnapshot) = synchronized(lock) {
        if (op.generation != generation) throw CancellationException()
        val updated = change(state)
        beforeWrite()
        store.write(updated) // publish only after durable, encrypted atomic write
        state = updated
    }
    fun login(username: String, password: String, rememberPassword: Boolean = false, forceLecturers: Boolean = true) {
        if (rememberPassword && password.length > 8192) throw PlanException("Hasło jest zbyt długie do zapamiętania.")
        val normalized = username.trim()
        val op = synchronized(lock) {
            if (state.logoutPending) throw PlanException("Najpierw dokończ wylogowanie lub usuń ostrzeżenie.")
            begin(emptyList()) // strict new session, never inherit an old user's cookies
        }
        var authenticated = false
        var persisted = false
        try {
            op.client.login(normalized, password)
            authenticated = true
            synchronized(lock) {
                if (op.generation != generation) throw CancellationException()
                // Only a verified login may replace the owner. Commit the new owner and
                // an empty plan atomically, so another account never inherits old lessons.
                val sameOwner = state.username?.equals(normalized, true) == true
                val previous = if (sameOwner) state else AccountSnapshot()
                val updated = previous.copy(username = if (sameOwner) state.username else normalized, cookies = op.client.cookies(), needsLogin = false,
                    hasRememberedPassword = rememberPassword)
                store.writeWithPassword(updated, if (rememberPassword) password else null)
                state = updated
                persisted = true
            }
            synchronize(op, allowEmpty = false, forceLecturers = forceLecturers)
        } catch (failure: Exception) {
            // Until the first durable commit this session must not replace the previous account.
            if (!persisted) throw cleanupUncommittedLogin(op, failure, authenticated)
            recordFailure(op, failure)
            throw failure
        }
    }
    fun checkConnection() {
        val op = synchronized(lock) { begin(emptyList()) }
        try { op.client.checkConnection() } finally { op.client.cancel() }
    }
    fun refresh(allowEmpty: Boolean = false, forceLecturers: Boolean = true) {
        var username = ""
        var savedPassword: String? = null
        var needsLogin = false
        var op = synchronized(lock) {
            if (state.username == null || state.logoutPending) throw SessionExpired()
            username = state.username!!
            needsLogin = state.needsLogin
            if (needsLogin && !state.hasRememberedPassword) throw SessionExpired()
            begin(if (needsLogin) emptyList() else state.cookies)
        }
        var automaticLogin = false
        var authenticated = false
        var persisted = false
        try {
            if (!needsLogin) {
                try { synchronize(op, allowEmpty, forceLecturers); return }
                catch (expired: SessionExpired) {
                    op = synchronized(lock) {
                        if (op.generation != generation) throw CancellationException()
                        if (!state.hasRememberedPassword) throw expired
                        begin(emptyList()) // fresh isolated session, never inherit expired cookies
                    }
                }
            }
            // Do not touch the secret unless the existing session has actually expired.
            savedPassword = synchronized(lock) {
                if (op.generation != generation) throw CancellationException()
                if (state.hasRememberedPassword) store.readRememberedPassword(username) else null
            } ?: throw SessionExpired()
            automaticLogin = true
            op.client.login(username, savedPassword!!)
            authenticated = true
            var attemptedWrite = false
            try {
                // The normal renewal path commits the new cookies and plan in a single write.
                synchronize(op, allowEmpty, forceLecturers, beforeWrite = { attemptedWrite = true })
                persisted = true
            } catch (failure: Exception) {
                // A download/import error must retain the old plan and the now-verified session.
                // A failed atomic write is not retried here; the new session will be revoked.
                if (!attemptedWrite && failure !is CancellationException && failure !is SessionExpired) {
                    commit(op) { it.copy(cookies = op.client.cookies(), needsLogin = false) }
                    persisted = true
                }
                throw failure
            } // exactly one reauthentication attempt per explicit refresh
        } catch (failure: Exception) {
            val reported = if (automaticLogin && !persisted)
                cleanupUncommittedLogin(op, failure, authenticated) else failure
            // An expired/temporarily unavailable verification page does not prove a bad password.
            if (automaticLogin && !authenticated && failure is AuthenticationRejected) {
                commit(op) { it.copy(needsLogin = true, hasRememberedPassword = false, cookies = emptyList()) }
            }
            recordFailure(op, failure)
            throw reported
        } finally { savedPassword = null }
    }
    private fun cleanupUncommittedLogin(op: Operation, failure: Exception, authenticated: Boolean): Exception {
        if (!authenticated && !op.client.hasAuthenticatedCookie()) return failure
        if (failure is PortalPaused) {
            op.client.cancel()
            return failure
        }
        // The original client may already be cancelled or past its deadline. Revoke only its new,
        // isolated session; never reuse the previous account's cookies or overwrite its snapshot.
        var cleanup: PortalSession? = null
        var confirmed = false
        try {
            cleanup = factory(op.client.cookies())
            cleanup.limitOperationTo(20)
            cleanup.logout()
            confirmed = true
        } catch (_: Exception) {
            // Failure is reported explicitly below; no raw exception or cookie is logged.
        } finally { cleanup?.cancel() }
        if (failure is CancellationException) return failure
        return PlanException(accountFailureMessage(failure) + if (confirmed)
            " Nową sesję serwera wylogowano; poprzedni zapis konta zachowano."
            else " Nie potwierdzono wylogowania nowej sesji serwera. Poprzedni zapis konta zachowano.")
    }
    /** Delete only the cached plan. Invalidate details/refreshes before the atomic write. */
    fun clearPlan() = synchronized(lock) {
        if (state.username == null || state.logoutPending) throw PlanException("Brak aktywnego konta.")
        active?.cancel(); generation++
        lecturerPlanHtml = null
        val updated = state.copy(events = emptyList(), syncedAt = null, lecturerByCode = emptyMap(), lecturerVerification = null)
        store.write(updated) // write() retains the password for the same owner, when opted in.
        state = updated
    }
    fun forgetPassword() = synchronized(lock) {
        active?.cancel(); generation++
        lecturerPlanHtml = null
        val updated = state.copy(hasRememberedPassword = false)
        store.write(updated)
        state = updated
    }
    private fun synchronize(op: Operation, allowEmpty: Boolean, forceLecturers: Boolean, beforeWrite: () -> Unit = {}) {
        val calendar = op.client.download()
        val imported = CalendarImport.parse(calendar.text, calendar.names)
        synchronized(lock) {
            commit(op, beforeWrite) { previous ->
                if (imported.isEmpty() && previous.events.isNotEmpty() && !allowEmpty) throw EmptyCalendar()
                val syncedAt = now()
                previous.copy(events = imported.withLecturers(previous.lecturerByCode), cookies = op.client.cookies(),
                    syncedAt = syncedAt, needsLogin = false,
                    lecturerVerification = previous.planLecturerVerification(imported, syncedAt, forceLecturers))
            }
            if (state.lecturerVerification?.pendingCodes?.isNotEmpty() == true) lecturerPlanHtml = calendar.planHtml
        }
    }
    /** A separate, cancellable operation; never holds the UI's foreground refresh open. */
    fun cancelLecturers() { activeLecturers?.cancel() }

    fun enrichSavedLecturers(priorityDay: () -> LocalDate? = { null }, isAllowed: () -> Boolean = { true },
        onSaved: (AccountSnapshot) -> Unit = {}): AccountSnapshot {
        val current: AccountSnapshot
        val initialPlanHtml: String?
        val verification: LecturerVerification
        val op = synchronized(lock) {
            if (!isAllowed() || state.username == null || state.logoutPending || state.needsLogin || state.cookies.isEmpty()) return state
            current = state
            verification = current.planLecturerVerification(current.events, now(), force = false)
            if (verification.pendingCodes.isEmpty()) return state
            initialPlanHtml = lecturerPlanHtml
            begin(state.cookies).also { activeLecturers = it.client }
        }
        fun checkActive() {
            if (!isAllowed() || op.generation != generation) throw CancellationException()
        }
        try {
            synchronized(lock) { checkActive() }
            val pending = verification.pendingCodes.toMutableSet()
            val result = op.client.enrichLecturers(current.events, verification.pendingCodes, initialPlanHtml, priorityDay) { code, name ->
                if (name.isBlank() || !pending.remove(code)) return@enrichLecturers
                commit(op) { previous ->
                    checkActive()
                    val changed = mapOf(code to name)
                    previous.copy(events = previous.events.withLecturers(changed), cookies = op.client.cookies(),
                        lecturerByCode = previous.lecturerByCode + changed,
                        lecturerVerification = LecturerVerification(
                            if (pending.isEmpty()) now() else verification.completedAt, pending.toSet()))
                }
                onSaved(synchronized(lock) {
                    checkActive()
                    state
                })
            }
            return synchronized(lock) {
                checkActive()
                val cookies = op.client.cookies()
                if (cookies != state.cookies || result.sessionExpired)
                    commit(op) { it.copy(cookies = cookies, needsLogin = result.sessionExpired) }
                state
            }
        } finally {
            synchronized(lock) { if (activeLecturers === op.client) activeLecturers = null }
        }
    }
    private fun recordFailure(op: Operation, failure: Exception) {
        synchronized(lock) {
            if (op.generation != generation || state.logoutPending || failure is CancellationException) return
            // A failed fresh login must not replace the previous valid session.
            if (state.username != null && failure is SessionExpired)
                commit(op) { it.copy(needsLogin = true, cookies = op.client.cookies()) }
        }
    }
    fun logout(onLocalCleared: () -> Unit = {}) {
        val op = synchronized(lock) {
            if (state.logoutPending) throw PlanException("Wylogowanie już oczekuje na ponowienie.")
            if (state.username == null) return
            val session = begin(state.cookies)
            val pending = AccountSnapshot(cookies = state.cookies, logoutPending = true,
                logoutDeadline = now().plus(Duration.ofHours(24)))
            // Invalidate all old operations first, then durably delete account and plan together.
            store.write(pending)
            state = pending
            session
        }
        onLocalCleared()
        finishLogout(op)
    }
    fun retryLogout() {
        val op = synchronized(lock) {
            if (!state.logoutPending) return
            if (state.logoutDeadline?.isAfter(now()) != true) {
                val expired = state.copy(cookies = emptyList())
                store.write(expired); state = expired
                throw PlanException("Minął czas ponawiania. Wylogowanie serwera jest niepotwierdzone. Usuń ostrzeżenie, aby kontynuować.")
            }
            begin(state.cookies)
        }
        finishLogout(op)
    }
    private fun finishLogout(op: Operation) {
        try {
            op.client.logout()
            commit(op) { AccountSnapshot() }
        } catch (e: Exception) {
            commit(op) { it.copy(cookies = op.client.cookies()) }
            throw e
        }
    }
    fun forgetLogoutWarning() = synchronized(lock) {
        if (!state.logoutPending) return@synchronized
        active?.cancel(); generation++
        store.write(AccountSnapshot())
        state = AccountSnapshot()
    }
    fun cancel() = synchronized(lock) { generation++; active?.cancel(); lecturerPlanHtml = null }
}
