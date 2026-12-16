package pl.pjatk.plan.demo

import java.time.Duration
import java.time.Instant
import java.time.LocalDate

sealed interface DayItem {
    val key: String
    data class Class(val lesson: Lesson) : DayItem { override val key = "class:${lesson.id}" }
    data class Break(val start: Instant, val end: Instant) : DayItem {
        override val key = "break:$start:$end"
        val minutes: Long get() = Duration.between(start, end).toMinutes()
    }
}

fun Lesson.begins(): Instant = startAt ?: date.atTime(start).atZone(Warsaw).toInstant()
fun Lesson.finishes(): Instant = endAt ?: endDate.atTime(end).atZone(Warsaw).toInstant()

/** Gaps are derived from the union of occupied time, never persisted as calendar events. */
fun dayTimeline(lessons: List<Lesson>, showBreaks: Boolean = true): List<DayItem> {
    val result = mutableListOf<DayItem>()
    var occupiedUntil: Instant? = null
    var occupiedDay: LocalDate? = null
    lessons.sortedBy { it.begins() }.forEach { lesson ->
        val start = lesson.begins()
        val end = lesson.finishes()
        val previous = occupiedUntil
        if (showBreaks && occupiedDay == lesson.date && previous != null && start > previous) result.add(DayItem.Break(previous, start))
        result.add(DayItem.Class(lesson))
        occupiedUntil = if (occupiedDay != lesson.date || previous == null) end else maxOf(previous, end)
        occupiedDay = lesson.date
    }
    return result
}

enum class LessonState { FINISHED, CURRENT, NEXT, SCHEDULED }
fun lessonState(lesson: Lesson, day: List<Lesson>, now: Instant): LessonState =
    lessonState(lesson, now, day.asSequence().map { it.begins() }.filter { it > now }.minOrNull())

internal fun lessonState(lesson: Lesson, now: Instant, nextStart: Instant?): LessonState = when {
    now >= lesson.finishes() -> LessonState.FINISHED
    now >= lesson.begins() -> LessonState.CURRENT
    lesson.begins() == nextStart -> LessonState.NEXT
    else -> LessonState.SCHEDULED
}

/** First strictly future point in a sorted list; shared by the clock and upcoming marker. */
internal fun nextTime(sorted: List<Instant>, now: Instant): Instant? {
    var low = 0; var high = sorted.size
    while (low < high) {
        val middle = (low + high) ushr 1
        if (sorted[middle] <= now) low = middle + 1 else high = middle
    }
    return sorted.getOrNull(low)
}
fun remainingMinutes(now: Instant, until: Instant): Long = ((Duration.between(now, until).seconds.coerceAtLeast(0) + 59) / 60)
fun adjacentClassDay(dates: List<LocalDate>, selected: LocalDate, direction: Int): LocalDate? =
    if (direction < 0) dates.filter { it < selected }.maxOrNull() else dates.filter { it > selected }.minOrNull()

/** Match Scriptable's day-relative upcoming label without hours spanning multiple days. */
internal fun untilLessonLabel(now: Instant, start: Instant): String {
    val today = now.atZone(Warsaw).toLocalDate()
    val day = start.atZone(Warsaw).toLocalDate()
    return when (day) {
        today -> "za " + durationLabel(remainingMinutes(now, start))
        today.plusDays(1) -> "jutro, " + ClockLabel.format(start)
        else -> "za ${java.time.temporal.ChronoUnit.DAYS.between(today, day)} dni"
    }
}
