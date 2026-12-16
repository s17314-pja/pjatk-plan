package pl.pjatk.plan.demo

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.time.Instant
import java.time.LocalDate
import java.time.format.DateTimeFormatter

internal fun weekDates(day: LocalDate): List<LocalDate> {
    val first = day.minusDays((day.dayOfWeek.value - 1).toLong())
    return (0L..6L).map(first::plusDays)
}
internal fun weekRangeLabel(day: LocalDate): String {
    val days = weekDates(day)
    val first = days.first(); val last = days.last()
    val full = DateTimeFormatter.ofPattern("d MMMM yyyy", Polish)
    val month = DateTimeFormatter.ofPattern("d MMMM", Polish)
    return when {
        first.year != last.year -> first.format(full) + " – " + last.format(full)
        first.month != last.month -> first.format(month) + " – " + last.format(full)
        else -> first.dayOfMonth.toString() + " – " + last.format(full)
    }
}
internal fun durationLabel(minutes: Long): String = when {
    minutes < 60 -> "$minutes min"
    minutes % 60 == 0L -> "${minutes / 60} godz."
    else -> "${minutes / 60} godz. ${minutes % 60} min"
}

@Composable
internal fun WeekDayCard(day: LocalDate, lessons: List<Lesson>, now: Instant, appearance: Appearance, onClick: () -> Unit) {
    val p = LocalPlanPalette.current
    val today = day == now.atZone(Warsaw).toLocalDate()
    val surface = if (lessons.isEmpty()) p.background else p.surface
    val secondary = remember(p, surface) { readableInk(p.secondary, surface) }
    val text = remember(p, surface) { readableInk(p.text, surface) }
    val description = remember(day, lessons) {
        day.format(DayLabel) + ". " + if (lessons.isEmpty()) "Brak zajęć w zapisanym planie. Otwórz dzień"
        else lessons.joinToString("; ") { "${it.subject}, ${ClockLabel.format(it.begins())}–${ClockLabel.format(it.finishes())}" } + ". Otwórz dzień"
    }
    Surface(onClick = onClick, color = surface, shape = RoundedCornerShape(13.dp),
        border = if (today || lessons.isEmpty()) BorderStroke(1.dp, if (today) readableInk(p.interfaceColor, surface) else p.actionBorder) else null,
        modifier = Modifier.fillMaxWidth().parityFocusOutline(13.dp).semantics { contentDescription = description }) {
        Row(Modifier.padding(10.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Column(Modifier.widthIn(min = 44.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Text(day.format(DateTimeFormatter.ofPattern("EEE", Polish)), fontSize = 12.sp, color = if (today) readableInk(p.interfaceColor, surface) else secondary)
                Text(day.dayOfMonth.toString(), fontSize = 20.sp, fontWeight = FontWeight.SemiBold, color = if (today) readableInk(p.interfaceColor, surface) else text)
            }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                if (lessons.isEmpty()) Text(if (today) "Brak zajęć · dzisiaj" else "Brak zajęć", fontSize = 13.sp, color = secondary)
                else {
                    val end = lessons.maxOf { it.finishes() }
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                        Text("${ClockLabel.format(lessons.first().begins())}–${ClockLabel.format(end)}", fontSize = 14.sp, color = text, fontWeight = FontWeight.SemiBold)
                        if (today) Text("dzisiaj", fontSize = 12.sp, color = p.accent)
                    }
                    lessons.forEach { lesson ->
                        val current = now >= lesson.begins() && now < lesson.finishes()
                        val exercise = lesson.type.contains("ćw", true) || lesson.type.contains("lab", true) || lesson.type.contains("proj", true)
                        val tile = if (exercise) p.exerciseBackground else p.lectureBackground
                        val tileInk = readableInk(p.text, tile)
                        val shape = RoundedCornerShape(5.dp)
                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                            Box(Modifier.width(4.dp).height(11.dp).background(if (exercise) p.exercise else p.lecture, RoundedCornerShape(2.dp)))
                            FlowRow(Modifier.weight(1f).background(tile, shape)
                                .then(if (current) Modifier.border(1.dp, readableInk(p.current, tile), shape) else Modifier)
                                .padding(horizontal = 5.dp, vertical = 3.dp),
                                horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text(lesson.subjectCode.ifBlank { "—" }, Modifier.widthIn(min = 32.dp),
                                    fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = tileInk)
                                Text("${ClockLabel.format(lesson.begins())} – ${ClockLabel.format(lesson.finishes())}",
                                    fontSize = 13.sp, color = tileInk)
                            }
                        }
                    }
                }
            }
            Text("›", color = secondary, fontSize = 18.sp)
        }
    }
}

/** A toggle returns to the last explicit day in this week, then today, first class day or Monday. */
internal fun dayForWeek(selected: LocalDate, lastOpened: LocalDate, dates: List<LocalDate>, today: LocalDate): LocalDate {
    val days = weekDates(selected)
    return when {
        lastOpened in days -> lastOpened
        today in days -> today
        else -> dates.filter { it in days }.minOrNull() ?: days.first()
    }
}
