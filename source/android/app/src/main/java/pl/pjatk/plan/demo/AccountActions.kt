package pl.pjatk.plan.demo

/** UI callbacks are injectable so refresh/session-expiry can be checked without portal credentials. */
internal class AccountActions(
    val login: (String, String, Boolean) -> Unit,
    val refresh: (Boolean) -> Unit,
    val logout: () -> Unit,
    val retryLogout: () -> Unit,
    val forgetWarning: () -> Unit,
    val load: () -> Unit,
    val prioritizeLecturers: (java.time.LocalDate) -> Unit = {},
    val enterDemo: () -> Unit = {},
    val exitDemo: () -> Unit = {},
)
