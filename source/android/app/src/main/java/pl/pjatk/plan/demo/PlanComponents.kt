package pl.pjatk.plan.demo

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.TextAutoSize
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.delay
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.time.Instant
import java.time.LocalDate
import java.time.YearMonth

@Composable
internal fun LessonCard(lesson: Lesson, state: LessonState, now: Instant, showLecturers: Boolean = true) {
    val palette = LocalPlanPalette.current
    val exercise = lesson.type.contains("ćw", true) || lesson.type.contains("lab", true) || lesson.type.contains("proj", true)
    val accent = if (exercise) palette.exercise else palette.lecture
    val surface = if (exercise) palette.exerciseBackground else palette.lectureBackground
    val statusInk = remember(state, palette, accent, surface) {
        readableInk(if (state == LessonState.CURRENT) palette.current else accent, surface)
    }
    val secondary = remember(palette, surface) { readableInk(palette.secondary, surface) }
    val subjectInk = remember(palette, surface) { readableInk(palette.text, surface) }
    val border = when (state) { LessonState.CURRENT -> BorderStroke(2.dp, readableInk(palette.current, surface))
        LessonState.NEXT -> BorderStroke(1.dp, readableInk(accent, surface)); else -> null }
    Surface(color = surface, shape = RoundedCornerShape(14.dp),
        modifier = Modifier.fillMaxWidth()) {
        Box {
            // Paint the status ring first; the category stripe covers its left edge and meets its arcs.
            if (border != null) Box(Modifier.matchParentSize().border(border, RoundedCornerShape(14.dp)))
            Row(Modifier.height(IntrinsicSize.Min)) {
                Box(Modifier.width(4.dp).fillMaxHeight().background(accent))
                Column(Modifier.weight(1f).padding(horizontal = 12.dp, vertical = 10.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                    Text("${ClockLabel.format(lesson.begins())} – ${ClockLabel.format(lesson.finishes())}",
                        fontSize = 14.sp, color = secondary)
                    val subject = lesson.subjectCode.takeIf {
                        it.isNotBlank() && lesson.subject != it && !lesson.subject.startsWith("$it - ")
                    }?.let { "$it - ${lesson.subject}" } ?: lesson.subject
                    val subjectSize = when { subject.length > 58 -> 14.4.sp; subject.length > 38 -> 15.36.sp; else -> 16.8.sp }
                    Text(subject, Modifier.semantics { heading() }, fontSize = subjectSize, lineHeight = subjectSize * 1.25f, fontWeight = FontWeight.Bold,
                        color = subjectInk)
                    val details = listOf(lesson.type, lesson.room.takeIf { it.isNotBlank() }?.let { "Sala $it" }.orEmpty()).filter { it.isNotBlank() }.joinToString(" · ")
                    if (details.isNotBlank()) Text(details, fontSize = 14.sp, color = secondary)
                    if (showLecturers && lesson.lecturer.isNotBlank()) Text(lesson.lecturer, fontSize = 14.sp, color = secondary)
                    if (state == LessonState.CURRENT) {
                        CurrentLessonStatus(lesson, now, palette, statusInk, surface)
                    } else if (state != LessonState.SCHEDULED) {
                        val label = when (state) {
                            LessonState.NEXT -> "Następne · ${untilLessonLabel(now, lesson.begins())}"
                            else -> "Zakończone"
                        }
                        Text(label, Modifier.padding(top = 3.dp), fontSize = 13.sp, fontWeight = FontWeight.SemiBold,
                            color = if (state == LessonState.FINISHED) secondary else statusInk)
                    }
                }
            }
        }
    }
}

@Composable
internal fun BreakCard(pause: DayItem.Break, now: Instant) {
    val current = now >= pause.start && now < pause.end
    val palette = LocalPlanPalette.current
    val surface = if (current) palette.breakBackground else palette.background
    val accent = palette.breakInk
    val ink = if (current) palette.breakInk else palette.secondary
    Surface(color = surface, shape = RoundedCornerShape(12.dp),
        border = if (current) BorderStroke(1.dp, ink) else null,
        modifier = Modifier.fillMaxWidth().drawWithContent {
            drawContent()
            if (!current) {
                val width = 1.dp.toPx()
                drawRoundRect(palette.secondary, topLeft = androidx.compose.ui.geometry.Offset(width / 2, width / 2),
                    size = androidx.compose.ui.geometry.Size(size.width - width, size.height - width),
                    cornerRadius = androidx.compose.ui.geometry.CornerRadius(12.dp.toPx()),
                    style = androidx.compose.ui.graphics.drawscope.Stroke(width,
                        pathEffect = androidx.compose.ui.graphics.PathEffect.dashPathEffect(floatArrayOf(4.dp.toPx(), 3.dp.toPx()))))
            }
        }) {
        Column(Modifier.padding(horizontal = 12.dp, vertical = 9.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                Icon(painterResource(R.drawable.ic_coffee), contentDescription = null, modifier = Modifier.size(18.dp), tint = accent)
                Text("Przerwa · ${durationLabel(pause.minutes)}", Modifier.semantics { heading() }, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = ink)
            }
            Text("${ClockLabel.format(pause.start)} – ${ClockLabel.format(pause.end)}", fontSize = 13.sp, color = ink)
            if (current) {
                CurrentBreakStatus(pause, now, surface, ink)
            }
        }
    }
}

@Composable
private fun runningNow(initial: Instant): Instant {
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val clock by produceState(initial, lifecycle) {
        lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) { value = Instant.now(); delay(1000) }
        }
    }
    return clock
}

@Composable
private fun CurrentLessonStatus(lesson: Lesson, initial: Instant, palette: PlanPalette, ink: Color, surface: Color) {
    val now = runningNow(initial)
    FlowRow(Modifier.padding(top = 3.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text("● TRWA TERAZ", Modifier.background(palette.currentBadge, RoundedCornerShape(5.dp)).padding(horizontal = 6.dp, vertical = 3.dp),
            color = palette.currentBadgeInk, fontSize = 11.sp, fontWeight = FontWeight.Bold)
        Text("Do końca: ${durationLabel(remainingMinutes(now, lesson.finishes()))}", fontSize = 13.sp, color = readableInk(palette.text, surface))
    }
    val progress = ((now.toEpochMilli() - lesson.begins().toEpochMilli()).toFloat() /
        (lesson.finishes().toEpochMilli() - lesson.begins().toEpochMilli()).coerceAtLeast(1)).coerceIn(0f, 1f)
    val track = mixColor(surface, palette.current, .18f)
    ScheduleProgress(progress, readableInk(palette.current, track), track, "Postęp zajęć", Modifier.padding(top = 4.dp))
}

@Composable
private fun CurrentBreakStatus(pause: DayItem.Break, initial: Instant, surface: Color, ink: Color) {
    val now = runningNow(initial)
    Text("Trwa teraz · pozostało ${durationLabel(remainingMinutes(now, pause.end))}", fontSize = 13.sp, color = ink)
    val progress = ((now.toEpochMilli() - pause.start.toEpochMilli()).toFloat() /
        (pause.end.toEpochMilli() - pause.start.toEpochMilli()).coerceAtLeast(1)).coerceIn(0f, 1f)
    ScheduleProgress(progress, ink, mixColor(surface, ink, .18f),
        "Postęp przerwy", Modifier.padding(top = 5.dp))
}

@Composable
internal fun CalendarMonthGrid(month: YearMonth, selected: LocalDate, today: LocalDate, dates: Set<LocalDate>,
    onSelect: (LocalDate) -> Unit, rowHeight: androidx.compose.ui.unit.Dp,
    dayFocus: androidx.compose.ui.focus.FocusRequester?, interactive: Boolean) {
    val p = LocalPlanPalette.current
    val ink = readableInk(p.text, p.calendarBackground)
    val secondary = readableInk(p.secondary, p.calendarBackground)
    Surface(color = p.calendarBackground, contentColor = ink, shape = RoundedCornerShape(14.dp),
        modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.fillMaxWidth().padding(8.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Row(Modifier.fillMaxWidth()) {
                listOf("Pn", "Wt", "Śr", "Cz", "Pt", "So", "Nd").forEach {
                    BasicText(it, Modifier.weight(1f), maxLines = 1, softWrap = false,
                        style = LocalTextStyle.current.copy(textAlign = TextAlign.Center,
                            color = secondary),
                        autoSize = TextAutoSize.StepBased(minFontSize = 8.sp, maxFontSize = 12.sp, stepSize = 1.sp))
                }
            }
            val first = calendarDays(month).first()
            List(42) { first.plusDays(it.toLong()) }.chunked(7).forEach { week ->
                Row(Modifier.fillMaxWidth()) {
                    week.forEach dayCell@ { day ->
                        if (YearMonth.from(day) != month) {
                            Spacer(Modifier.weight(1f).height(rowHeight))
                            return@dayCell
                        }
                        val chosen = day == selected
                        val active = day in dates
                        val calendarAccent = readableInk(p.interfaceColor, p.calendarBackground)
                        val bg = if (chosen) calendarAccent else Color.Transparent
                        val dayInk = if (chosen) readableInk(Color.White, bg) else if (active) calendarAccent else ink
                        Column(Modifier.weight(1f).heightIn(min = rowHeight).clip(RoundedCornerShape(9.dp))
                            .background(bg).then(if (day == today && !chosen) Modifier.border(1.dp, readableInk(p.interfaceColor, p.calendarBackground), RoundedCornerShape(9.dp)) else Modifier)
                            .then(if (dayFocus != null && day == (selected.takeIf { YearMonth.from(it) == month } ?: month.atDay(1)))
                                Modifier.focusRequester(dayFocus) else Modifier).parityFocusOutline(9.dp)
                            .clickable(enabled = interactive, role = Role.Button) { onSelect(day) }.semantics(mergeDescendants = true) {
                                contentDescription = day.format(DayLabel) + if (active) ", są zajęcia" else ", brak zajęć"
                                this.selected = chosen
                            }.padding(vertical = 7.dp), horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            // Keep all seven columns visible; fit only a label that exceeds its cell.
                            BasicText(day.dayOfMonth.toString(), Modifier.fillMaxWidth(), maxLines = 1, softWrap = false,
                                style = LocalTextStyle.current.copy(color = dayInk, textAlign = TextAlign.Center,
                                    fontWeight = if (chosen || active) FontWeight.Bold else FontWeight.Normal),
                                autoSize = TextAutoSize.StepBased(minFontSize = 8.sp, maxFontSize = 14.sp, stepSize = 1.sp))
                            Box(Modifier.size(4.dp).background(if (active) dayInk else Color.Transparent, CircleShape))
                        }
                    }
                }
            }
        }
    }
}

/** Continuous rounded bar like Scriptable: no Material gap, stop dot or indeterminate animation. */
@Composable
internal fun ScheduleProgress(progress: Float, fill: Color, track: Color, label: String, modifier: Modifier = Modifier) {
    val value = progress.coerceIn(0f, 1f)
    Box(modifier.fillMaxWidth().height(7.dp).clip(RoundedCornerShape(5.dp))
        .background(track).progressSemantics(value).semantics { contentDescription = label }) {
        Box(Modifier.fillMaxHeight().fillMaxWidth(value).background(fill, RoundedCornerShape(5.dp)))
    }
}
