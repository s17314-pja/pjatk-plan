package pl.pjatk.plan.demo

import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.PagerDefaults
import androidx.compose.foundation.pager.PagerSnapDistance
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.SaveableStateHolder
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.focusProperties
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.*
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.flow.collectLatest
import java.time.Instant
import java.time.LocalDate

internal data class DayPageRequest(val id: Int, val day: LocalDate)

/** Native drag/snap: neighboring class days move under the finger, without a second gesture detector. */
@Composable
internal fun DayPlanPager(selected: LocalDate, dates: List<LocalDate>, byDay: Map<LocalDate, List<Lesson>>,
    now: Instant, nextStart: Instant?, appearance: Appearance, focusRequest: Int, account: String?,
    enabled: Boolean, request: DayPageRequest?, stateHolder: SaveableStateHolder,
    onSelect: (LocalDate) -> Unit, onRequestConsumed: () -> Unit) {
    // Include a selected free date, e.g. Today/calendar, between its adjacent class days.
    val pages = remember(dates, selected) { (dates + selected).distinct().sorted() }
    val pager = rememberPagerState(initialPage = pages.indexOf(selected), pageCount = { pages.size })
    var programmatic by remember { mutableStateOf(false) }
    var userScroll by remember { mutableStateOf(false) }
    val latestPages by rememberUpdatedState(pages)
    val latestSelect by rememberUpdatedState(onSelect)
    val latestEnabled by rememberUpdatedState(enabled)
    val latestRequest by rememberUpdatedState(request)
    val motion = rememberMotionScale()
    LaunchedEffect(selected, pages, request, enabled) {
        programmatic = true; userScroll = false
        try {
            val target = if (enabled) request?.day ?: selected else selected
            val index = pages.indexOf(target)
            if (index >= 0) {
                if (enabled && request != null && motion > 0) pager.animateScrollToPage(index, animationSpec = tween(250))
                else if (pager.currentPage != index || pager.currentPageOffsetFraction != 0f) pager.scrollToPage(index)
                if (request != null) { if (enabled) latestSelect(target); onRequestConsumed() }
            } else if (request != null) onRequestConsumed()
        } finally { programmatic = false; userScroll = false }
    }
    LaunchedEffect(pager) {
        snapshotFlow { pager.isScrollInProgress to pager.settledPage }.collectLatest { (moving, page) ->
            if (moving && !programmatic) userScroll = true
            if (!moving && userScroll && !programmatic) {
                userScroll = false
                if (latestEnabled && latestRequest == null) latestPages.getOrNull(page)?.let(latestSelect)
            }
        }
    }
    HorizontalPager(state = pager, modifier = Modifier.fillMaxSize().testTag("day-pager"),
        key = { pages[it].toString() }, beyondViewportPageCount = 1,
        verticalAlignment = Alignment.Top, userScrollEnabled = enabled && request == null,
        overscrollEffect = null,
        flingBehavior = PagerDefaults.flingBehavior(state = pager,
            pagerSnapDistance = PagerSnapDistance.atMost(1), snapPositionalThreshold = .18f,
            snapAnimationSpec = tween(250))) { index ->
        val day = pages[index]
        val active = enabled && index == pager.settledPage
        stateHolder.SaveableStateProvider(day.toString()) {
            DayPlanList(day, byDay[day].orEmpty(), now, nextStart, appearance, focusRequest, account, active)
        }
    }
}

@Composable
private fun DayPlanList(day: LocalDate, lessons: List<Lesson>, now: Instant, nextStart: Instant?,
    appearance: Appearance, focusRequest: Int, account: String?, active: Boolean) {
    val p = LocalPlanPalette.current
    val timeline = remember(lessons, appearance.showBreaks) { dayTimeline(lessons, appearance.showBreaks) }
    val positions = remember(lessons) { lessons.map { Triple(it.id, it.begins(), it.finishes()) } }
    val scroll = rememberSaveable(day, positions, appearance.showBreaks, focusRequest, account, saver = LazyListState.Saver) {
        val clock = Instant.now()
        val index = if (active && day == clock.atZone(Warsaw).toLocalDate()) {
            val current = timeline.indexOfFirst {
                when (it) {
                    is DayItem.Class -> clock >= it.lesson.begins() && clock < it.lesson.finishes()
                    is DayItem.Break -> clock >= it.start && clock < it.end
                }
            }
            val next = timeline.indexOfFirst { it is DayItem.Class && it.lesson.begins() > clock }
            (if (current >= 0) current else next).takeIf { it >= 0 }?.plus(1) ?: 0
        } else 0
        LazyListState(firstVisibleItemIndex = index)
    }
    LazyColumn(state = scroll, modifier = Modifier.fillMaxSize()
        .focusProperties { canFocus = active }
        .then(if (active) Modifier.testTag("day-list") else Modifier.clearAndSetSemantics { }),
        userScrollEnabled = active, contentPadding = PaddingValues(top = 8.dp, bottom = 16.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)) {
        item("count") {
            Text("Liczba zajęć: ${lessons.size}", Modifier.semantics {
                if (active) liveRegion = LiveRegionMode.Polite
                contentDescription = day.format(DayLabel) + ". Liczba zajęć: ${lessons.size}"
            }, fontSize = 13.sp, color = p.secondary)
        }
        if (lessons.isEmpty()) item("empty") {
            Column(Modifier.fillMaxWidth().padding(vertical = 24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Text("Brak zajęć w zapisanym planie na ten dzień", fontSize = 16.sp)
            }
        }
        items(timeline, key = { it.key }) { item ->
            when (item) {
                is DayItem.Class -> LessonCard(item.lesson, lessonState(item.lesson, now, nextStart), now, appearance.showLecturers)
                is DayItem.Break -> BreakCard(item, now)
            }
        }
    }
}
