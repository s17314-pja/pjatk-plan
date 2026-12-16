package pl.pjatk.plan.demo

import android.content.SharedPreferences
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import kotlin.random.Random

internal class PortalPaused(val untilMillis: Long, reason: String? = null) : PlanException(pauseMessage(untilMillis, reason)) {
    companion object {
        private fun pauseMessage(until: Long, reason: String?): String {
            val seconds = ((until - System.currentTimeMillis() + 999) / 1000).coerceAtLeast(1)
            val wait = if (seconds < 60) "$seconds s" else "${(seconds + 59) / 60} min"
            val description = reason ?: "Portal PJATK jest chwilowo niedostępny."
            return "$description Spróbuj ponownie za $wait"
        }
    }
}

internal class PortalBackoff(private val storage: SharedPreferences? = null) {
    private var until = storage?.getLong("until", 0) ?: 0L
    private var failures = (storage?.getInt("failures", 0) ?: 0).coerceIn(0, 5)

    private fun readNewerPause() {
        val saved = storage?.getLong("until", 0) ?: return
        if (saved > until) {
            until = saved
            failures = storage.getInt("failures", 0).coerceIn(0, 5)
        }
    }

    @Synchronized fun check() {
        readNewerPause()
        if (until > System.currentTimeMillis()) throw PortalPaused(until)
    }

    @Synchronized fun pause(retryAfter: String? = null, reason: String? = null): PortalPaused {
        readNewerPause()
        val now = System.currentTimeMillis()
        failures = if (until >= now - 30 * 60_000L) (failures + 1).coerceAtMost(5) else 1
        val delay = (60_000L shl (failures - 1)).coerceAtMost(15 * 60_000L)
        val late = Random.nextLong(10_001)
        val lastPossibleDelay = Long.MAX_VALUE / 2 - now
        val requested = retryAfter?.trim()?.let { value ->
            if (value.isNotEmpty() && value.all { it in '0'..'9' }) {
                (value.toLongOrNull() ?: Long.MAX_VALUE).coerceAtMost(lastPossibleDelay / 1000) * 1000
            } else {
                runCatching { ZonedDateTime.parse(value, DateTimeFormatter.RFC_1123_DATE_TIME).toInstant().toEpochMilli() - now }
                    .getOrDefault(0)
            }
        } ?: 0
        until = maxOf(until, now + maxOf(delay, requested.coerceAtMost(lastPossibleDelay)) + late)
        storage?.edit()?.putLong("until", until)?.putInt("failures", failures)?.commit()
        return PortalPaused(until, reason)
    }
}
