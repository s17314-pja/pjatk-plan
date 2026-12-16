package pl.pjatk.plan.demo

import android.os.Build
import android.os.Bundle
import androidx.compose.animation.Crossfade
import androidx.compose.animation.core.tween
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.KeyboardArrowUp
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import kotlinx.coroutines.delay
import java.time.Instant
import java.time.LocalDate
import java.time.YearMonth
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlin.math.abs

internal val Polish = Locale.forLanguageTag("pl-PL")
internal val DayLabel = DateTimeFormatter.ofPattern("EEEE, d MMMM", Polish)
internal val MonthLabel = DateTimeFormatter.ofPattern("LLLL yyyy", Polish)
internal val ClockLabel = DateTimeFormatter.ofPattern("HH:mm", Polish).withZone(Warsaw)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            // Android 12+ handles root Back itself (including predictive back-to-home).
            // Match that background-task behavior on older Android without finishing Activity.
            BackHandler(enabled = Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
                moveTaskToBack(true)
            }
            val store = remember { AppearanceStore(applicationContext) }
            val initialAppearance = remember { store.loadSnapshot() }
            var appearance by remember { mutableStateOf(initialAppearance.second) }
            var appearanceRevision by remember { mutableLongStateOf(initialAppearance.first) }
            val editorRevision = appearanceRevision
            AccountPlanApp(appearance, {
                store.save(it, editorRevision).also { saved -> if (saved) appearance = it }
            }, onAppearanceReset = {
                val snapshot = store.loadSnapshot()
                appearance = snapshot.second; appearanceRevision = snapshot.first
            })
        }
    }
}

@Composable
private fun AccountPlanApp(appearance: Appearance, onAppearance: (Appearance) -> Boolean, onAppearanceReset: () -> Unit, account: AccountViewModel = viewModel()) {
    val ui by account.ui.collectAsStateWithLifecycle()
    val reset by account.appearanceRevision.collectAsStateWithLifecycle()
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(account, lifecycle) {
        lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            account.refreshOnOpen()
            account.retryPortalWhileVisible()
        }
    }
    LaunchedEffect(reset) { if (reset > 0) onAppearanceReset() }
    val actions = remember(account) { AccountActions(account::login, account::refresh, account::logout,
        account::retryLogout, account::forgetWarning, account::load,
        prioritizeLecturers = account::prioritizeLecturers, enterDemo = account::enterDemo, exitDemo = account::exitDemo) }
    var demoAppearance by remember { mutableStateOf<Appearance?>(null) }
    LaunchedEffect(ui.demo) { if (!ui.demo) demoAppearance = null }
    val effective = if (ui.demo) demoAppearance ?: appearance else appearance
    PlanTextScaling(effective.textPercent) {
        PlanTheme(effective) {
            PlanApp(effective, {
                if (ui.demo) demoAppearance = it
                else if (onAppearance(it)) account.setShowLecturers(it.showLecturers)
            }, ui, actions)
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun PlanContent(appearance: Appearance, onAppearance: (Appearance) -> Unit, ui: AccountUi, actions: AccountActions) {
    val palette = LocalPlanPalette.current
    if (ui.initializing) {
        Scaffold(containerColor = palette.background) { padding ->
            Column(Modifier.fillMaxSize().padding(padding).padding(24.dp).testTag("startup-loader"),
                horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
                CircularProgressIndicator(Modifier.size(36.dp))
                Spacer(Modifier.height(18.dp))
                Text("Wczytywanie zapisanego planu…", textAlign = TextAlign.Center,
                    modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
            }
        }
        return
    }
    val hasSavedSnapshot = ui.snapshot.syncedAt != null || ui.snapshot.events.isNotEmpty()
    if (ui.loginFlow && !hasSavedSnapshot && !ui.snapshot.logoutPending) {
        WelcomeTheme { WelcomeScreen(ui, actions, initialUsername = ui.snapshot.username.orEmpty()) }
        return
    }
    val hasAccount = ui.snapshot.username != null || ui.demo
    BackHandler(enabled = ui.demo) { actions.exitDemo() }
    if (!hasAccount) {
        if (ui.snapshot.logoutPending) {
            PendingLogoutSettings(appearance, onAppearance, ui, actions)
        } else WelcomeTheme { WelcomeScreen(ui, actions) }
        return
    }
    val events = remember(ui.snapshot.events, ui.snapshot.lecturerVerification, ui.lecturersBeforeVerification, hasAccount) {
        if (hasAccount) ui.planLessons() else emptyList()
    }
    val schedulePositions = remember(events) { events.map { Triple(it.id, it.begins(), it.finishes()) } }
    val byDay = remember(events) { events.groupBy { it.date } }
    val dates = remember(byDay) { byDay.keys.sorted() }
    val dateSet = remember(dates) { dates.toSet() }
    val starts = remember(events) { events.map { it.begins() }.distinct() }
    val transitions = remember(events) { events.flatMap { listOf(it.begins(), it.finishes()) }.distinct().sorted() }
    val firstDay = initialPlanDay(events, Instant.now())
    var initialDayPending by rememberSaveable(ui.snapshot.username) { mutableStateOf(events.none { it.finishes() > Instant.now() }) }
    var selectedText by rememberSaveable(ui.snapshot.username) { mutableStateOf(firstDay.toString()) }
    var monthText by rememberSaveable(ui.snapshot.username) { mutableStateOf(YearMonth.from(firstDay).toString()) }
    var dayRequest by remember { mutableStateOf<DayPageRequest?>(null) }
    var dayRequestId by remember { mutableIntStateOf(0) }
    val dayStateHolder = rememberSaveableStateHolder()
    var calendarOpen by rememberSaveable { mutableStateOf(false) }
    var weekly by rememberSaveable { mutableStateOf(false) }
    var lastOpenedText by rememberSaveable { mutableStateOf(firstDay.toString()) }
    var settingsOpen by rememberSaveable { mutableStateOf(false) }
    var loginRequested by rememberSaveable { mutableStateOf(false) }
    var refreshRequested by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(ui.busy, ui.snapshot.needsLogin, ui.snapshot.hasRememberedPassword) {
        if (refreshRequested && !ui.busy) {
            if (ui.snapshot.needsLogin && !ui.snapshot.hasRememberedPassword) loginRequested = true
            refreshRequested = false
        }
    }
    LaunchedEffect(events, initialDayPending) {
        if (initialDayPending) events.firstOrNull { it.finishes() > Instant.now() }?.date?.let {
            selectedText = it.toString(); lastOpenedText = selectedText; monthText = YearMonth.from(it).toString()
            initialDayPending = false
        }
    }
    val dateFocus = remember { androidx.compose.ui.focus.FocusRequester() }
    val calendarFocus = remember { androidx.compose.ui.focus.FocusRequester() }
    var calendarReturn by remember { mutableIntStateOf(0) }
    LaunchedEffect(calendarReturn) { if (calendarReturn > 0) { withFrameNanos { }; dateFocus.requestFocus() } }
    val hasSavedPlan = ui.snapshot.syncedAt != null || events.isNotEmpty()
    var previouslySaved by rememberSaveable { mutableStateOf(hasSavedPlan) }
    LaunchedEffect(hasSavedPlan) {
        if (previouslySaved && !hasSavedPlan) {
            selectedText = LocalDate.now(Warsaw).toString(); lastOpenedText = selectedText
            monthText = YearMonth.from(LocalDate.now(Warsaw)).toString()
            calendarOpen = false; dayRequest = null; initialDayPending = true
        }
        previouslySaved = hasSavedPlan
    }
    val selected = LocalDate.parse(selectedText)
    LaunchedEffect(selected) { actions.prioritizeLecturers(selected) }
    val days = remember(selected) { weekDates(selected) }
    val weekLessons = remember(byDay, days) { days.flatMap { byDay[it].orEmpty() } }
    val missingWeekCodes = remember(weekLessons) { weekLessons.any { it.subjectCode.isBlank() } }
    var focusRequest by remember { mutableIntStateOf(0) }
    val weekListState = rememberSaveable(weekDates(selected).first(), schedulePositions,
        focusRequest, ui.snapshot.username, saver = LazyListState.Saver) { LazyListState() }
    var now by remember { mutableStateOf(Instant.now()) }
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    LaunchedEffect(lifecycle, transitions, starts) {
        lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) {
                val clock = Instant.now()
                now = clock
                val minute = 60_000L - Math.floorMod(clock.toEpochMilli(), 60_000L)
                val transition = nextTime(transitions, clock)?.let {
                    java.time.Duration.between(clock, it).toMillis().coerceAtLeast(1)
                } ?: Long.MAX_VALUE
                val countdown = nextTime(starts, clock)?.let {
                    val remaining = java.time.Duration.between(clock, it).toMillis()
                    Math.floorMod(remaining, 60_000L).takeIf { value -> value > 0 } ?: 60_000L
                } ?: Long.MAX_VALUE
                delay(minOf(minute, transition, countdown))
            }
        }
    }
    val nextStart = remember(starts, now) { nextTime(starts, now) }
    // Account changes must not retain a previous user's day. Preserve rotation state.
    var previousAccount by rememberSaveable { mutableStateOf(ui.snapshot.username) }
    LaunchedEffect(ui.snapshot.username, ui.busy) {
        if (!ui.busy && previousAccount != ui.snapshot.username) { selectedText = initialPlanDay(events, Instant.now()).toString(); weekly = false; lastOpenedText = selectedText }
        if (!ui.busy) previousAccount = ui.snapshot.username
    }
    fun selectDay(day: LocalDate, rememberDay: Boolean = true) {
        dayRequest = null
        initialDayPending = false
        if (calendarOpen) calendarReturn++
        selectedText = day.toString(); monthText = YearMonth.from(day).toString(); calendarOpen = false
        if (rememberDay) lastOpenedText = selectedText
    }
    fun move(direction: Int) {
        if (weekly) selectDay(selected.plusDays(direction * 7L), rememberDay = false)
        else if (dayRequest == null) adjacentClassDay(dates, selected, direction)?.let {
            dayRequestId++; dayRequest = DayPageRequest(dayRequestId, it)
        }
    }
    fun toggleView() {
        dayRequest = null
        if (weekly) {
            val day = dayForWeek(selected, LocalDate.parse(lastOpenedText), dates, LocalDate.now(Warsaw))
            weekly = false
            selectDay(day)
        } else {
            lastOpenedText = selectedText
            calendarOpen = false
            weekly = true
        }
    }
    BackHandler(enabled = !settingsOpen && calendarOpen) {
        calendarOpen = false; calendarReturn++
    }
    Scaffold(containerColor = MaterialTheme.colorScheme.background) { padding ->
        BoxWithConstraints(Modifier.fillMaxSize().padding(padding)) {
            val headerLimit = maxHeight * .48f
            Column(Modifier.fillMaxSize().padding(horizontal = 16.dp)) {
                Column(Modifier.fillMaxWidth().heightIn(max = headerLimit).verticalScroll(rememberScrollState())) {
                    FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween,
                        verticalArrangement = Arrangement.Center) {
                        Text("Twój plan", Modifier.semantics { heading() }.align(Alignment.CenterVertically).padding(end = 4.dp),
                            fontSize = 18.sp, fontWeight = FontWeight.Bold)
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            if (hasAccount) PlanViewToggle(weekly, ::toggleView)
                            if (!ui.demo) PlanIconButton(R.drawable.ic_refresh, "Odśwież plan", onClick = {
                                if (!hasAccount || ui.snapshot.needsLogin && !ui.snapshot.hasRememberedPassword) loginRequested = true
                                else { refreshRequested = true; actions.refresh(false) }
                            }, enabled = !ui.busy && !ui.storageError && !ui.snapshot.logoutPending)
                            PlanPill("Dzisiaj", { weekly = false; selectDay(LocalDate.now(Warsaw)); focusRequest++ })
                            PlanIconButton(R.drawable.ic_settings, "Ustawienia", { settingsOpen = true })
                        }
                    }
                    if (ui.demo) Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween) {
                        Text("Demo · przykładowy plan", Modifier.weight(1f), fontSize = 12.sp)
                        TextButton(onClick = actions.exitDemo) { Text("Wróć do logowania") }
                    }
                    if (hasAccount) ui.snapshot.syncedAt?.let {
                        Text("✓ Zaktualizowano " + if (it.atZone(Warsaw).toLocalDate() == LocalDate.now(Warsaw)) "o " + ClockLabel.format(it)
                            else DateTimeFormatter.ofPattern("d MMM, HH:mm", Polish).withZone(Warsaw).format(it),
                            fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    if (!settingsOpen && !loginRequested && ui.message.isNotBlank()) {
                        Text(notificationText(ui.message), Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                            fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    if (ui.busy && !settingsOpen && !loginRequested) LinearProgressIndicator(Modifier.fillMaxWidth().padding(vertical = 3.dp).testTag("account-progress"))
                    if (hasAccount) Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        PlanIconButton(Icons.AutoMirrored.Filled.KeyboardArrowLeft, if (weekly) "Poprzedni tydzień" else "Poprzedni dzień z zajęciami", { move(-1) }, weekly || adjacentClassDay(dates, selected, -1) != null)
                        PressFeedback { interaction, feedback ->
                        TextButton(onClick = { dayRequest = null; calendarOpen = !calendarOpen; monthText = YearMonth.from(selected).toString() },
                            interactionSource = interaction,
                            shape = RoundedCornerShape(12.dp),
                            colors = ButtonDefaults.textButtonColors(containerColor = if (calendarOpen) palette.actionBorder else palette.actionSurface,
                                contentColor = readableInk(palette.text, if (calendarOpen) palette.actionBorder else palette.actionSurface)),
                            border = BorderStroke(1.dp, if (calendarOpen) MaterialTheme.colorScheme.primary else LocalPlanPalette.current.actionBorder),
                            modifier = feedback.weight(1f).heightIn(min = 48.dp).focusRequester(dateFocus).parityFocusOutline(12.dp).semantics {
                                contentDescription = "Wybierz datę: " + (if (weekly) weekRangeLabel(selected) else selected.format(DayLabel))
                                liveRegion = LiveRegionMode.Polite
                                stateDescription = if (calendarOpen) "Kalendarz otwarty" else "Kalendarz zamknięty"
                            }, contentPadding = PaddingValues(horizontal = 4.dp)) {
                            Icon(androidx.compose.ui.res.painterResource(R.drawable.ic_calendar), contentDescription = null, modifier = Modifier.size(18.dp).testTag("date-calendar-icon"))
                            Spacer(Modifier.width(6.dp))
                            PlanDateLabel(selected,
                                if (weekly) dayForWeek(selected, LocalDate.parse(lastOpenedText), dates, LocalDate.now(Warsaw)) else selected,
                                weekly, Modifier.weight(1f, fill = false).testTag("date-label-slot"))
                            Icon(if (calendarOpen) Icons.Default.KeyboardArrowUp else Icons.Default.KeyboardArrowDown, null, Modifier.size(18.dp))
                        }
                        }
                        PlanIconButton(Icons.AutoMirrored.Filled.KeyboardArrowRight, if (weekly) "Następny tydzień" else "Następny dzień z zajęciami", { move(1) }, weekly || adjacentClassDay(dates, selected, 1) != null)
                    }
                }
                BoxWithConstraints(Modifier.fillMaxWidth().weight(1f)) {
                    val density = LocalDensity.current
                    val swipeThreshold = with(density) { 56.dp.toPx() }
                    if (!calendarOpen) Crossfade(targetState = weekly, modifier = Modifier.fillMaxSize(),
                        animationSpec = tween(160), label = "plan-view") { weekView ->
                        val interactive = weekView == weekly && !settingsOpen && !loginRequested
                        if (weekView) {
                            LazyColumn(state = weekListState, modifier = Modifier.fillMaxSize()
                                .then(if (interactive) Modifier.testTag("day-list") else Modifier.clearAndSetSemantics { })
                                .pointerInput(dates, selectedText, interactive) {
                                    if (interactive) {
                                        var distance = 0f
                                        detectHorizontalDragGestures(onDragStart = { distance = 0f }, onDragCancel = { distance = 0f },
                                            onDragEnd = { if (abs(distance) >= swipeThreshold) move(if (distance < 0) 1 else -1) },
                                            onHorizontalDrag = { change, amount -> change.consume(); distance += amount })
                                    }
                                }, contentPadding = PaddingValues(top = 8.dp, bottom = 16.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                if (missingWeekCodes) item("week-missing-codes") {
                                    Text("Brak kodu oznaczono —. Odśwież plan, aby uzupełnić skróty ze starszego zapisu", fontSize = 12.sp, color = palette.secondary)
                                }
                                items(days, key = { "week:$it" }) { day ->
                                    WeekDayCard(day, byDay[day].orEmpty(), now, appearance) {
                                        if (interactive) { weekly = false; selectDay(day) }
                                    }
                                }
                            }
                        } else DayPlanPager(selected, dates, byDay, now, nextStart, appearance, focusRequest,
                            ui.snapshot.username, interactive, dayRequest, dayStateHolder,
                            onSelect = { selectDay(it) }, onRequestConsumed = { dayRequest = null })
                    }
                    if (calendarOpen) {
                        LaunchedEffect(monthText) { withFrameNanos { }; calendarFocus.requestFocus() }
                        val rows = 6
                        val rowHeight = ((maxHeight - 106.dp) / rows).coerceAtLeast(48.dp)
                        Box(Modifier.fillMaxSize().background(palette.calendarBackground)) {
                            Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
                                CalendarPanel(YearMonth.parse(monthText), selected, now.atZone(Warsaw).toLocalDate(), dateSet,
                                    { monthText = it.toString() }, { selectDay(it) }, rowHeight, calendarFocus)
                            }
                        }
                    }
                }
            }
        }
    }
    if (settingsOpen) ModalBottomSheet(onDismissRequest = { settingsOpen = false }, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        sheetMaxWidth = 540.dp, dragHandle = null, shape = RoundedCornerShape(topStart = 20.dp, topEnd = 20.dp),
        containerColor = MaterialTheme.colorScheme.surface) {
        WithPlanDensity {
            SettingsContent(appearance, onAppearance, {
                if (ui.demo) {
                    Text("Demo — ustawienia nie będą zapisane")
                    TextButton(onClick = actions.exitDemo) { Text("Wróć do logowania") }
                } else SettingsAccountControls(ui, actions.login, actions.refresh,
                    { settingsOpen = false; loginRequested = false; actions.logout() },
                    actions.retryLogout, actions.forgetWarning, actions.load,
                    onReturnToPlan = { settingsOpen = false; calendarReturn++ })
            }, onClose = { settingsOpen = false })
        }
    }
    if (loginRequested) LoginDialog(ui.snapshot.username.orEmpty(), onDismiss = { loginRequested = false; calendarReturn++ }, onLogin = actions.login, accountUi = ui)
}

/** A failed server logout opens recovery settings, with no live login form underneath. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun PendingLogoutSettings(appearance: Appearance, onAppearance: (Appearance) -> Unit,
    ui: AccountUi, actions: AccountActions) {
    var settings by rememberSaveable { mutableStateOf(true) }
    if (!settings) { WelcomeTheme { WelcomeScreen(ui, actions) }; return }
    Box(Modifier.fillMaxSize().background(LocalPlanPalette.current.background))
    ModalBottomSheet(onDismissRequest = { settings = false },
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        sheetMaxWidth = 540.dp, dragHandle = null,
        containerColor = LocalPlanPalette.current.surface) {
        WithPlanDensity { SettingsContent(appearance, onAppearance, {
            SettingsAccountControls(ui, actions.login, actions.refresh, actions.logout, actions.retryLogout,
                actions.forgetWarning, actions.load)
        }, { settings = false }) }
    }
}
