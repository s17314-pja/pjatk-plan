package pl.pjatk.plan.demo

import java.time.Instant

/** Local sample only. No account, cookies, import or persistent storage. */
internal fun demoPlan(now: Instant = Instant.now()): AccountSnapshot {
    val today = now.atZone(Warsaw).toLocalDate()
    val subjects = mapOf(
        "ASD" to Triple("Algorytmy i struktury danych", "wykład", "Bitamoto Ada"),
        "PAM" to Triple("Programowanie aplikacji mobilnych", "ćwiczenia", "Ramenowicz Marek"),
        "SMG" to Triple("Silniki i mechanika gier", "wykład", "Kitsuniewska Iga"),
        "TPP" to Triple("Typografia i projektowanie publikacji", "ćwiczenia", "Matchała Olek"),
        "MA3D" to Triple("Modelowanie i animacja 3D", "ćwiczenia", "Origamińska Nina"),
        "PI" to Triple("Projektowanie interfejsów", "wykład", "Origamińska Nina"),
        "JAP5" to Triple("Język japoński 5", "ćwiczenia", "Kanjiński Kamil"),
        "KWJ" to Triple("Kultura współczesnej Japonii", "wykład", "Sakurańska Ewa"),
        "HSJ" to Triple("Historia sztuki japońskiej", "wykład", "Sakurańska Ewa"),
        "PIO" to Triple("Projektowanie interaktywnej opowieści", "ćwiczenia", "Matchała Olek"))
    val schedules = listOf(listOf("ASD", "PAM", "SMG"), listOf("ASD", "JAP5", "PI", "MA3D"),
        listOf("TPP", "MA3D", "PIO"), listOf("KWJ", "JAP5", "HSJ", "PIO"), listOf("JAP5", "TPP"))
    val times = listOf("08:15", "10:00", "12:15", "14:00").map(java.time.LocalTime::parse)
    val events = schedules.flatMapIndexed { index, codes ->
        val day = today.plusDays(index - 1L)
        codes.mapIndexed { slot, code ->
            val (subject, type, lecturer) = subjects.getValue(code)
            val start = day.atTime(times[slot]).atZone(Warsaw).toInstant()
            CalendarEvent("demo-$day-$slot", start, start.plusSeconds(90 * 60), subject,
                type = type, room = if (type == "wykład") "A101" else "B204", lecturer = lecturer, subjectCode = code)
        }
    }
    return AccountSnapshot(events = events)
}
