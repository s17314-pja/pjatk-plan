package pl.pjatk.plan.demo

import java.time.*
import java.time.format.DateTimeFormatter
import java.time.format.ResolverStyle

internal const val MAX_PLAN_LESSONS = 20000

data class CalendarEvent(val id: String, val start: Instant, val end: Instant,
    val subject: String, val type: String = "", val room: String = "",
    val lecturer: String = "", val group: String = "", val subjectCode: String = "",
    val lecturerFetchedAt: Instant? = null, val lecturerFailedAt: Instant? = null) {
    internal fun lessonDayCount(): Int = (java.time.temporal.ChronoUnit.DAYS.between(
        start.atZone(Warsaw).toLocalDate(), end.minusNanos(1).atZone(Warsaw).toLocalDate()) + 1).toInt()
    fun lessons(): List<Lesson> {
        val result = mutableListOf<Lesson>()
        var day = start.atZone(Warsaw).toLocalDate()
        while (day.atStartOfDay(Warsaw).toInstant() < end) {
            val from = maxOf(start, day.atStartOfDay(Warsaw).toInstant())
            val until = minOf(end, day.plusDays(1).atStartOfDay(Warsaw).toInstant())
            val localEnd = until.atZone(Warsaw)
            result.add(Lesson(id + "@" + day, day, from.atZone(Warsaw).toLocalTime(), localEnd.toLocalTime(),
                subject, type, room, lecturer, group, localEnd.toLocalDate(), from, until, subjectCode))
            day = day.plusDays(1)
        }
        return result
    }
}

/** Deliberately strict initial export profile: reject incomplete/unsupported calendars atomically. */
object CalendarImport {
    private data class Property(val name: String, val params: Map<String, String>, val value: String)
    private val format = DateTimeFormatter.ofPattern("uuuuMMdd'T'HHmmss").withResolverStyle(ResolverStyle.STRICT)
    fun parse(text: String, names: Map<String, String> = emptyMap()): List<CalendarEvent> {
        try { return read(text, names) }
        catch (e: PlanException) { throw e }
        catch (_: Exception) { throw PlanException("Kalendarz zawiera niepoprawne daty lub strukturę. Zapisany plan zachowano.") }
    }
    private fun property(line: String): Property {
        require(line.length <= 65536)
        var quote = false; var colon = -1
        for (i in line.indices) {
            if (line[i] == '"') quote = !quote
            if (line[i] == ':' && !quote) { colon = i; break }
        }
        require(colon > 0 && !quote)
        val tokens = Regex("""(?:[^;"]|"[^"]*")+""").findAll(line.substring(0, colon)).map { it.value }.toList()
        val name = tokens.first().uppercase()
        require(Regex("[A-Z0-9-]+").matches(name))
        val parameters = mutableMapOf<String, String>()
        tokens.drop(1).forEach {
            val split = it.indexOf('='); require(split > 0)
            val key = it.substring(0, split).uppercase()
            require(!parameters.containsKey(key))
            parameters[key] = it.substring(split + 1).removeSurrounding("\"")
        }
        return Property(name, parameters, line.substring(colon + 1))
    }
    private fun date(p: Property): Instant {
        if (p.params["VALUE"]?.uppercase()?.let { it != "DATE-TIME" } == true)
            throw PlanException("Wydarzenia całodniowe nie są jeszcze obsługiwane. Zapisany plan zachowano.")
        val utc = p.value.endsWith('Z')
        require(Regex("""\d{8}T\d{6}Z?""").matches(p.value))
        val local = LocalDateTime.parse(p.value.removeSuffix("Z"), format)
        require(local.year in 1..9999)
        if (utc) { require(p.params["TZID"] == null); return local.toInstant(ZoneOffset.UTC) }
        val zone = p.params["TZID"]?.let(ZoneId::of)
            ?: throw PlanException("Kalendarz zawiera datę bez strefy czasowej. Zapisany plan zachowano.")
        val offsets = zone.rules.getValidOffsets(local)
        require(offsets.isNotEmpty()) // reject nonexistent time; first occurrence for overlap (RFC 5545)
        return local.toInstant(offsets.first())
    }
    private fun unescape(value: String): String {
        val result = StringBuilder(); var i = 0
        while (i < value.length) {
            val c = value[i++]
            if (c != '\\') result.append(c) else {
                require(i < value.length)
                when (val next = value[i++]) {
                    'n', 'N' -> result.append('\n')
                    '\\', ',', ';' -> result.append(next)
                    else -> throw IllegalArgumentException()
                }
            }
        }
        return result.toString()
    }
    private fun read(text: String, names: Map<String, String>): List<CalendarEvent> {
        require(text.length <= 8 * 1024 * 1024)
        val lines = text.trim().removePrefix("\uFEFF").replace("\r\n", "\n").replace('\r', '\n')
            .replace(Regex("\n[ \t]"), "").split('\n')
        require(lines.first() == "BEGIN:VCALENDAR" && lines.last() == "END:VCALENDAR")
        val stack = mutableListOf<String>(); val ids = mutableSetOf<String>()
        val events = mutableListOf<CalendarEvent>()
        var fields: MutableMap<String, Property>? = null
        var ended = false; var count = 0; var segments = 0
        for (line in lines) {
            if (line.isEmpty()) continue
            require(!ended)
            val p = property(line)
            when (p.name) {
                "BEGIN" -> {
                    val component = p.value.uppercase()
                    require(stack.size < 8 && Regex("[A-Z0-9-]+").matches(component))
                    require(if (stack.isEmpty()) component == "VCALENDAR" else component != "VCALENDAR")
                    if (component == "VEVENT") { require(stack == listOf("VCALENDAR")); fields = mutableMapOf() }
                    if (component == "VTIMEZONE") {
                        // IANA rules come from Android tzdata; custom definitions cannot silently override them.
                        throw PlanException("Niestandardowe definicje VTIMEZONE nie są jeszcze obsługiwane. Plan zachowano.")
                    }
                    stack.add(component)
                }
                "END" -> {
                    require(stack.isNotEmpty() && stack.removeAt(stack.lastIndex) == p.value.uppercase())
                    if (p.value.equals("VEVENT", true)) {
                        val f = requireNotNull(fields); count++; require(count <= 10000)
                        if (setOf("RRULE", "RDATE", "EXDATE", "EXRULE", "RECURRENCE-ID", "DURATION").any(f::containsKey))
                            throw PlanException("Ten kalendarz wymaga obsługi powtórzeń lub czasu DURATION. Plan zachowano.")
                        val id = unescape(requireNotNull(f["UID"]).value)
                        require(id.isNotBlank() && id.length <= 2048 && ids.add(id))
                        val start = date(requireNotNull(f["DTSTART"])); val end = date(requireNotNull(f["DTEND"]))
                        require(end > start && Duration.between(start, end) <= Duration.ofDays(31))
                        if (f["STATUS"]?.value?.uppercase() != "CANCELLED") {
                            val summary = unescape(f["SUMMARY"]?.value.orEmpty())
                            require(summary.length <= 16384)
                            val location = unescape(f["LOCATION"]?.value.orEmpty())
                            require(location.length <= 16384)
                            val match = Regex("""^(\S+)\s+(.+?)\s+s\.\s*(.+)$""").find(summary)
                            val code = match?.groupValues?.get(1) ?: summary
                            val subject = names[code] ?: code.ifBlank { "Zajęcia" }
                            require(subject.length <= 16384)
                            val event = CalendarEvent(id, start, end, subject,
                                match?.groupValues?.get(2).orEmpty(), location.ifBlank { match?.groupValues?.get(3).orEmpty() },
                                subjectCode = if (match != null || names.containsKey(code) || Regex("[A-Z0-9][A-Z0-9+._/#-]{0,31}").matches(code)) code else "")
                            // Reject before expanding potentially hundreds of thousands of day segments.
                            segments += event.lessonDayCount()
                            require(segments <= MAX_PLAN_LESSONS)
                            events.add(event)
                        }
                        fields = null
                    }
                    if (stack.isEmpty()) ended = true
                }
                else -> {
                    require(stack.isNotEmpty())
                    if (stack.last() == "VEVENT") {
                        val f = requireNotNull(fields)
                        if (p.name in setOf("UID", "DTSTART", "DTEND", "SUMMARY", "LOCATION", "STATUS",
                                "RRULE", "RDATE", "EXDATE", "EXRULE", "RECURRENCE-ID", "DURATION")) {
                            require(!f.containsKey(p.name)); f[p.name] = p
                        }
                    }
                }
            }
        }
        require(ended && stack.isEmpty() && fields == null)
        return events.sortedBy { it.start }
    }
}
