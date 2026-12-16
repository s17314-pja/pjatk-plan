package pl.pjatk.plan.demo

import androidx.compose.animation.core.tween
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.pager.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import java.time.LocalDate
import java.time.YearMonth

/** Native drag/snap, with only the settled center page exposed to TalkBack. */
@Composable
internal fun CalendarPanel(month: YearMonth, selected: LocalDate, today: LocalDate, dates: Set<LocalDate>,
    onMonth: (YearMonth) -> Unit, onSelect: (LocalDate) -> Unit, rowHeight: Dp = 48.dp, dayFocus: FocusRequester? = null) {
    key(month) {
        val pager = rememberPagerState(initialPage = 1, pageCount = { 3 })
        val scope = rememberCoroutineScope()
        val motion = rememberMotionScale()
        val latestMonth by rememberUpdatedState(onMonth)
        LaunchedEffect(pager) {
            snapshotFlow { pager.settledPage }.collect { page ->
                if (page != 1) latestMonth(month.plusMonths(page - 1L))
            }
        }
        fun move(direction: Int) {
            if (pager.isScrollInProgress || pager.settledPage != 1) return
            scope.launch {
                if (motion > 0) pager.animateScrollToPage(1 + direction, animationSpec = tween(250))
                else pager.scrollToPage(1 + direction)
            }
        }
        Column(Modifier.fillMaxWidth().testTag("calendar-panel")) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                PlanIconButton(Icons.AutoMirrored.Filled.KeyboardArrowLeft, "Poprzedni miesiąc", { move(-1) }, !pager.isScrollInProgress)
                Text(month.format(MonthLabel), Modifier.weight(1f).semantics { heading(); liveRegion = LiveRegionMode.Polite },
                    textAlign = TextAlign.Center, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
                PlanIconButton(Icons.AutoMirrored.Filled.KeyboardArrowRight, "Następny miesiąc", { move(1) }, !pager.isScrollInProgress)
            }
            HorizontalPager(pager, Modifier.fillMaxWidth().testTag("month-pager"), beyondViewportPageCount = 1,
                verticalAlignment = Alignment.Top, overscrollEffect = null,
                flingBehavior = PagerDefaults.flingBehavior(pager, pagerSnapDistance = PagerSnapDistance.atMost(1),
                    snapPositionalThreshold = .18f, snapAnimationSpec = tween(if (motion > 0) 250 else 0))) { index ->
                val active = index == 1 && !pager.isScrollInProgress
                Box(if (active) Modifier else Modifier.clearAndSetSemantics { }) {
                    CalendarMonthGrid(month.plusMonths(index - 1L), selected, today, dates,
                        onSelect, rowHeight, if (active) dayFocus else null, active)
                }
            }
        }
    }
}
