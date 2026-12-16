package pl.pjatk.plan.demo

internal fun notificationText(message: String): String {
    val text = message.trimEnd()
    return if (text.endsWith(".") && !text.endsWith("..")) text.dropLast(1) else text
}
