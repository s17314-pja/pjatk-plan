package pl.pjatk.plan.demo

import java.time.Duration
import java.time.Instant

data class LecturerVerification(val completedAt: Instant?, val pendingCodes: Set<String>)

internal fun isSubjectCode(code: String): Boolean = code.isNotEmpty() && code.none { it.isWhitespace() }

internal fun List<CalendarEvent>.withLecturers(names: Map<String, String>): List<CalendarEvent> =
    map { event -> names[event.subjectCode]?.let { event.copy(lecturer = it) } ?: event }

internal fun AccountSnapshot.migrateLecturers(): AccountSnapshot {
    if (username == null || logoutPending || events.none { it.lecturerFetchedAt != null || it.lecturerFailedAt != null })
        return this
    val candidates = mutableMapOf<String, MutableSet<String>>()
    for (event in events) {
        val name = event.lecturer.trim()
        // The previous Android format stored the verified name and the exact term in one event.
        if (isSubjectCode(event.subjectCode) && event.lecturerFetchedAt?.isAfter(Instant.EPOCH) == true && name.isNotEmpty())
            candidates.getOrPut(event.subjectCode) { mutableSetOf() }.add(name)
    }
    val names = candidates.filterValues { it.size == 1 }.mapValues { it.value.single() } + lecturerByCode
    val migrated = events.map { it.copy(lecturer = "", lecturerFetchedAt = null, lecturerFailedAt = null) }
    return copy(events = migrated.withLecturers(names), lecturerByCode = names)
}

internal fun AccountSnapshot.planLecturerVerification(
    imported: List<CalendarEvent>, now: Instant, force: Boolean,
): LecturerVerification {
    val previous = lecturerVerification
    val completed = previous?.completedAt?.takeUnless { it.isAfter(now) }
    val resume = previous?.pendingCodes?.takeIf { it.isNotEmpty() }
    val codes = imported.map { it.subjectCode }.filter(::isSubjectCode).toSet()
    if (!force && resume == null && completed != null && Duration.between(completed, now) < Duration.ofHours(24))
        return LecturerVerification(completed, codes - lecturerByCode.keys)

    val old = if (resume != null && !force) events.map { it.subjectCode }.toSet() else emptySet()
    val pending = if (force || resume == null) codes else codes.filterTo(mutableSetOf()) {
        it in resume || it !in old || it !in lecturerByCode
    }
    return if (pending.isEmpty()) LecturerVerification(now, emptySet()) else LecturerVerification(completed, pending)
}
