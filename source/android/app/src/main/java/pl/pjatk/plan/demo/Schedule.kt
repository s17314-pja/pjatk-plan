package pl.pjatk.plan.demo

import java.time.Duration
import java.time.LocalDate
import java.time.LocalTime
import java.time.YearMonth
import java.time.ZoneId

val Warsaw: ZoneId = ZoneId.of("Europe/Warsaw")

data class Lesson(
    val id: String,
    val date: LocalDate,
    val start: LocalTime,
    val end: LocalTime,
    val subject: String,
    val type: String,
    val room: String,
    val lecturer: String,
    val group: String,
    val endDate: LocalDate = date,
    val startAt: java.time.Instant? = null,
    val endAt: java.time.Instant? = null,
    val subjectCode: String = "",
) {
    val durationMinutes: Long get() = if (startAt != null && endAt != null) Duration.between(startAt, endAt).toMinutes()
        else Duration.between(date.atTime(start), endDate.atTime(end)).toMinutes()
}

fun lessonsForDay(events: List<Lesson>, day: LocalDate): List<Lesson> =
    events.filter { it.date == day }.sortedBy { it.start }

/** Monday-first six-row calendar, including neighboring months. */
fun calendarDays(month: YearMonth): List<LocalDate> {
    val first = month.atDay(1)
    val start = first.minusDays((first.dayOfWeek.value - 1).toLong())
    val rows = ((first.dayOfWeek.value - 1 + month.lengthOfMonth() + 6) / 7)
    return (0L until rows * 7L).map(start::plusDays)
}
