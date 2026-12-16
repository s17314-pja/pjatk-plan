package pl.pjatk.plan.demo

import java.time.Instant
import java.time.LocalDate

internal fun initialPlanDay(events: List<Lesson>, now: Instant): LocalDate =
    events.filter { it.finishes() > now }.minByOrNull { it.begins() }?.date ?: now.atZone(Warsaw).toLocalDate()
