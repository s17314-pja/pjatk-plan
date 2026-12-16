package pl.pjatk.plan.demo

import android.content.Context
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import org.json.JSONObject

/** A saved skin is independent of the currently edited palette. No account data lives here. */
data class SavedSkin(val theme: String, val colors: Map<String, String>, val base: String? = null)
data class Appearance(val showBreaks: Boolean = true, val textPercent: Int = 100,
    val lecture: String? = null, val exercise: String? = null, val pause: String? = null,
    val theme: String = "dark", val interfaceAccent: String? = null, val background: String? = null,
    val current: String? = null, val lectureBackground: String? = null, val exerciseBackground: String? = null,
    val buttonBackground: String? = null, val calendarBackground: String? = null,
    val skin: String? = null, val customSkin: SavedSkin? = null, val baseSkin: String? = null,
    val edited: Boolean = false, val showLecturers: Boolean = false) {
    // Kept for compatibility with existing callers; the settings UI now uses skins.
    fun selectTheme(value: String) = copy(theme = value, background = null)
    fun resetColors() = copy(lecture = null, exercise = null, pause = null, current = null,
        interfaceAccent = null, background = null, lectureBackground = null, exerciseBackground = null,
        buttonBackground = null, calendarBackground = null,
        theme = if (theme == "custom" || theme == "system") "dark" else theme)
    fun withColors(value: SavedSkin) = copy(theme = value.theme, lecture = value.colors["lecture"],
        exercise = value.colors["exercise"], pause = value.colors["pause"], current = value.colors["current"],
        interfaceAccent = value.colors["interface"], background = value.colors["background"],
        lectureBackground = value.colors["lectureBackground"], exerciseBackground = value.colors["exerciseBackground"],
        buttonBackground = value.colors["buttonBackground"], calendarBackground = value.colors["calendarBackground"],
        baseSkin = value.base, edited = false)
    fun selectSkin(id: String): Appearance {
        val saved = if (id == "custom") customSkin ?: SavedSkin(theme, colorValues(), baseSkin)
            else appearanceSkins.find { it.id == id }?.saved
        return saved?.let { withColors(it).copy(skin = id,
            customSkin = if (id == "custom") it else customSkin) } ?: this
    }
    fun saveCustom(): Appearance {
        val saved = SavedSkin(theme, colorValues(), baseSkin)
        return copy(customSkin = saved, skin = "custom", edited = false)
    }
    fun colorValues(): Map<String, String> = mapOf("lecture" to lecture, "exercise" to exercise,
        "pause" to pause, "current" to current, "interface" to interfaceAccent, "background" to background,
        "lectureBackground" to lectureBackground, "exerciseBackground" to exerciseBackground,
        "buttonBackground" to buttonBackground, "calendarBackground" to calendarBackground)
        .mapNotNull { (key, value) -> validColor(value)?.let { key to it } }.toMap()
}
data class AppearanceSkin(val id: String, val name: String, val surface: String, val text: String,
    val secondary: String, val saved: SavedSkin, val icon: Int,
    val japanese: String? = null, val reading: String? = null, val accentButtons: Boolean = false,
    val breakBackground: String? = null, val previousColors: Map<String, String> = emptyMap()) {
    val caption: String get() = name + if (japanese != null) " · $japanese（$reading）" else ""
}
val appearanceSkins = listOf(
    AppearanceSkin("papier", "Origami", "#FFFCF5", "#272B32", "#62615B",
        SavedSkin("custom", mapOf("background" to "#F4EFE4", "interface" to "#A83D36", "lecture" to "#355C7D", "exercise" to "#456C55", "pause" to "#966B2D", "current" to "#A83D36", "lectureBackground" to "#E6EDF2", "exerciseBackground" to "#E8EEDF", "buttonBackground" to "#E9E0D3", "calendarBackground" to "#FFFCF5"), "papier"), R.drawable.skin_papier, japanese = "折り紙", reading = "おりがみ", accentButtons = true, breakBackground = "#F0E5CC", previousColors = mapOf("background" to "#F5F1E8", "interface" to "#315F9A", "lecture" to "#315F9A", "exercise" to "#387256", "pause" to "#AA6B29", "current" to "#A66020", "lectureBackground" to "#E6EDF7", "exerciseBackground" to "#E3EFE5", "buttonBackground" to "#EDE7DB", "calendarBackground" to "#FFFCF6")),
    AppearanceSkin("sakura", "Sakura", "#FFFAFC", "#392C39", "#76616E",
        SavedSkin("custom", mapOf("background" to "#F8EEF1", "interface" to "#8D3A64", "lecture" to "#91476E", "exercise" to "#566C9A", "pause" to "#A46E31", "current" to "#7F477B", "lectureBackground" to "#F4DFE9", "exerciseBackground" to "#E6EAF6", "buttonBackground" to "#F0E0E7", "calendarBackground" to "#FFFAFC"), "sakura"), R.drawable.skin_sakura, japanese = "桜", reading = "さくら"),
    AppearanceSkin("matcha", "Matcha", "#FBFDF7", "#29372D", "#5C6B5E",
        SavedSkin("custom", mapOf("background" to "#EEF3E8", "interface" to "#3B6546", "lecture" to "#47724A", "exercise" to "#367779", "pause" to "#A0752C", "current" to "#866224", "lectureBackground" to "#E1ECD5", "exerciseBackground" to "#DAECE5", "buttonBackground" to "#E0EAD8", "calendarBackground" to "#FBFDF7"), "matcha"), R.drawable.skin_matcha, japanese = "抹茶", reading = "まっちゃ"),
    AppearanceSkin("zmierzch", "Zmierzch", "#30283F", "#F3ECFA", "#C2B2CE",
        SavedSkin("custom", mapOf("background" to "#211C30", "interface" to "#D1ABF4", "lecture" to "#C9ABEF", "exercise" to "#8FCAC4", "pause" to "#E5B68F", "current" to "#E9A3BE", "lectureBackground" to "#382C4C", "exerciseBackground" to "#273D42", "buttonBackground" to "#40334F", "calendarBackground" to "#30283F"), "zmierzch"), R.drawable.skin_zmierzch, japanese = "黄昏", reading = "たそがれ"),
    AppearanceSkin("grafit", "Kitsune", "#202A35", "#F0EADF", "#B9B2A5",
        SavedSkin("custom", mapOf("background" to "#141A21", "interface" to "#E7826D", "lecture" to "#93B4D3", "exercise" to "#A6C3A6", "pause" to "#D6B87D", "current" to "#E7826D", "lectureBackground" to "#253442", "exerciseBackground" to "#29382F", "buttonBackground" to "#303B48", "calendarBackground" to "#202A35"), "grafit"), R.drawable.skin_grafit, japanese = "狐", reading = "きつね", accentButtons = true, breakBackground = "#332E24", previousColors = mapOf("background" to "#151719", "interface" to "#F1C16D", "lecture" to "#9DB8E4", "exercise" to "#9BC8AF", "pause" to "#C9B38B", "current" to "#F1C16D", "lectureBackground" to "#29323D", "exerciseBackground" to "#27382F", "buttonBackground" to "#30353B", "calendarBackground" to "#23262A")),
    AppearanceSkin("jednorozec", "Landrynka", "#FFE3F2", "#3D073E", "#71224F",
        SavedSkin("custom", mapOf("background" to "#FF5DB1", "interface" to "#6200EA", "lecture" to "#7100FF", "exercise" to "#8C004D", "pause" to "#3E00C8", "current" to "#5300E8", "lectureBackground" to "#DFFF00", "exerciseBackground" to "#FF8D55", "buttonBackground" to "#FFD0E9", "calendarBackground" to "#FFE3F2"), "jednorozec"), R.drawable.skin_jednorozec),
)
internal const val DefaultAppearanceSkin = "grafit"
fun defaultAppearance() = Appearance().selectSkin(DefaultAppearanceSkin)
private fun validColor(value: String?): String? = value?.uppercase()?.takeIf { Regex("#[0-9A-F]{6}").matches(it) }
private val appearanceWriteLock = Any()
class AppearanceStore(context: Context) {
    private val preferences = context.getSharedPreferences("appearance", Context.MODE_PRIVATE)
    val revision: Long get() = preferences.getLong("revision", 0)
    fun loadSnapshot(): Pair<Long, Appearance> = synchronized(appearanceWriteLock) { revision to load() }
    fun load(): Appearance = synchronized(appearanceWriteLock) {
        if (preferences.all.keys.none { it != "revision" }) return@synchronized defaultAppearance()
        fun color(key: String) = validColor(preferences.getString(key, null))
        val background = color("background")
        val theme = preferences.getString("theme", "dark").takeIf {
            it in listOf("light", "dark") || it == "custom" && background != null
        } ?: "dark"
        val legacy = Appearance(preferences.getBoolean("breaks", true),
            preferences.getInt("text", 100).takeIf { it in listOf(100, 125, 150, 200) } ?: 100,
            color("lecture"), color("exercise"), color("pause"), theme,
            color("interface"), background, color("current"), color("lectureBackground"),
            color("exerciseBackground"), color("buttonBackground"), color("calendarBackground"), showLecturers = preferences.getBoolean("lecturers", false))
        if (!preferences.contains("schema")) {
            // Materialize the old effective palette, rather than replacing it with Grafit.
            val p = planPalette(legacy, false)
            val saved = SavedSkin(theme, mapOf("lecture" to colorHex(p.lecture), "exercise" to colorHex(p.exercise),
                "pause" to colorHex(p.pause), "current" to colorHex(p.current), "interface" to colorHex(p.interfaceColor),
                "background" to colorHex(p.background), "lectureBackground" to colorHex(p.surface),
                "exerciseBackground" to colorHex(p.surface), "buttonBackground" to colorHex(p.actionSurface),
                "calendarBackground" to colorHex(p.surface)))
            return@synchronized legacy.withColors(saved).copy(skin = "custom", customSkin = saved).also { save(it) }
        }
        val saved = runCatching {
            val obj = JSONObject(preferences.getString("customSkin", "")!!)
            val colors = obj.getJSONObject("colors")
            SavedSkin(obj.getString("theme").takeIf { it in listOf("light", "dark", "custom") } ?: "dark",
                setOf("lecture", "exercise", "pause", "current", "interface", "background",
                    "lectureBackground", "exerciseBackground", "buttonBackground", "calendarBackground")
                    .mapNotNull { key -> validColor(colors.optString(key))?.let { key to it } }.toMap(),
                obj.optString("base").takeIf { id -> appearanceSkins.any { it.id == id } })
        }.getOrNull()
        val loaded = legacy.copy(skin = preferences.getString("skin", null), customSkin = saved,
            baseSkin = preferences.getString("baseSkin", null), edited = preferences.getBoolean("edited", false))
        val preset = appearanceSkins.find { it.id == loaded.skin }
        // Upgrade only a complete, untouched old preset. Never rewrite a saved custom palette.
        if (!loaded.edited && preset != null && preset.previousColors.isNotEmpty() &&
            loaded.colorValues() == preset.previousColors) {
            return@synchronized loaded.selectSkin(preset.id).also { save(it) }
        }
        return@synchronized loaded
    }
    fun save(value: Appearance, expectedRevision: Long = revision): Boolean = synchronized(appearanceWriteLock) {
        // A callback captured by an editor before logout cannot restore cleared preferences.
        if (expectedRevision != revision) return@synchronized false
        val editor = preferences.edit().putInt("schema", 2).putBoolean("breaks", value.showBreaks)
            .putBoolean("lecturers", value.showLecturers).putInt("text", value.textPercent).putString("theme", value.theme)
            .putString("skin", value.skin).putString("baseSkin", value.baseSkin).putBoolean("edited", value.edited)
        for (key in listOf("lecture", "exercise", "pause", "current", "interface", "background",
            "lectureBackground", "exerciseBackground", "buttonBackground", "calendarBackground"))
            editor.putString(key, value.colorValues()[key])
        editor.putString("customSkin", value.customSkin?.let {
            JSONObject().put("theme", it.theme).put("colors", JSONObject(it.colors)).put("base", it.base).toString()
        })
        editor.apply()
        true
    }
    fun clear() = synchronized(appearanceWriteLock) {
        check(preferences.edit().clear().putLong("revision", revision + 1).commit())
    }
}
fun appearanceColor(hex: String?, fallback: Color): Color = validColor(hex)?.let {
    Color(0xFF000000L or it.drop(1).toLong(16))
} ?: fallback
fun colorHex(color: Color): String = "#%02X%02X%02X".format(
    (color.red * 255).toInt(), (color.green * 255).toInt(), (color.blue * 255).toInt())
/** Scriptable uses channel-wise sRGB mixing for its background tints. */
internal fun mixColor(from: Color, to: Color, amount: Float) = Color(
    red = from.red + (to.red - from.red) * amount,
    green = from.green + (to.green - from.green) * amount,
    blue = from.blue + (to.blue - from.blue) * amount)
fun colorContrast(a: Color, b: Color) = (maxOf(a.luminance(), b.luminance()) + .05f) /
    (minOf(a.luminance(), b.luminance()) + .05f)
/** Keep the chosen decoration; adapt its text equivalent to all actual surfaces. */
fun readableInk(accent: Color, surface: Color, otherSurfaces: List<Color> = emptyList()): Color {
    val surfaces = listOf(surface) + otherSurfaces
    if (surfaces.all { colorContrast(accent, it) >= 4.5f }) return accent
    val target = if (surface.luminance() > .179f) Color.Black else Color.White
    val luminances = surfaces.map { it.luminance() }
    for (step in 1..100) {
        val candidate = mixColor(accent, target, step / 100f)
        val light = candidate.luminance()
        if (luminances.all { (maxOf(light, it) + .05f) / (minOf(light, it) + .05f) >= 4.5f })
            return candidate
    }
    return target
}

data class PlanPalette(val dark: Boolean, val background: Color, val surface: Color, val finished: Color,
    val text: Color, val secondary: Color, val accent: Color, val interfaceColor: Color,
    val primary: Color, val primaryInk: Color, val actionSurface: Color, val actionBorder: Color, val actionIcon: Color,
    val lecture: Color, val exercise: Color, val pause: Color, val current: Color,
    val breakBackground: Color, val breakInk: Color, val currentBackground: Color, val currentTrack: Color,
    val lectureBackground: Color, val exerciseBackground: Color, val calendarBackground: Color,
    val currentInk: Color, val currentBadge: Color, val currentBadgeInk: Color, val currentFill: Color)

fun planPalette(a: Appearance, systemDark: Boolean): PlanPalette {
    fun c(hex: String) = appearanceColor(hex, Color.Black)
    val custom = a.theme == "custom" && validColor(a.background) != null
    val dark = if (custom) c(a.background!!).luminance() < .179f else a.theme != "light"
    val background = if (custom) c(a.background!!) else c(if (dark) "#111111" else "#F2F2F7")
    val base = appearanceSkins.find { it.id == a.baseSkin }
    val surface = if (base != null && a.background.equals(base.saved.colors["background"], true)) c(base.surface) else if (custom) mixColor(background, if (dark) Color.Black else Color.White, if (dark) .14f else .13f)
        else c(if (dark) "#202020" else "#FFFFFF")
    val finished = if (custom) mixColor(background, surface, .55f) else c(if (dark) "#1A1A1A" else "#E9E9EE")
    val text = readableInk(c(base?.text ?: if (dark) "#F5F5F5" else "#171717"), background, listOf(surface))
    val secondary = readableInk(c(base?.secondary ?: if (dark) "#AAAAAA" else "#58585F"), background, listOf(surface, finished))
    val interfaceColor = appearanceColor(a.interfaceAccent, c(if (dark) "#5895FF" else "#245DC1"))
    val accent = readableInk(interfaceColor, background, listOf(surface))
    val primary = if (base?.accentButtons == true && a.buttonBackground.equals(base.saved.colors["buttonBackground"], true))
        interfaceColor else appearanceColor(a.buttonBackground, appearanceColor(a.interfaceAccent, c("#2865C8")))
    val actionSurface = appearanceColor(a.buttonBackground, if (custom) mixColor(surface, text, .06f) else c(if (dark) "#292E37" else "#E8ECF3"))
    val actionBorder = if (custom) mixColor(actionSurface, text, .38f) else c(if (dark) "#525D6D" else "#B4BDCB")
    val actionIcon = readableInk(if (a.interfaceAccent != null || custom) interfaceColor
        else c(if (dark) "#D1D9E7" else "#35455E"), actionSurface)
    val lecture = appearanceColor(a.lecture, c(if (dark) "#5895FF" else "#245DC1"))
    val exercise = appearanceColor(a.exercise, c(if (dark) "#34C759" else "#21863C"))
    val pause = appearanceColor(a.pause, c(if (dark) "#E5B35B" else "#8B5E0B"))
    val current = appearanceColor(a.current, c(if (dark) "#FFC14D" else "#B77900"))
    val breakBackground = if (base?.breakBackground != null &&
        a.background.equals(base.saved.colors["background"], true) && a.pause.equals(base.saved.colors["pause"], true))
        c(base.breakBackground) else if (custom) mixColor(surface, pause, .07f) else if (a.pause != null) mixColor(background, pause, .07f)
        else c(if (dark) "#211C14" else "#FFF6E5")
    val customCurrent = a.current != null || custom
    val currentBackground = if (customCurrent) mixColor(surface, current, .10f) else c(if (dark) "#30291B" else "#FFF5DA")
    val currentTrack = if (customCurrent) mixColor(currentBackground, current, .22f) else c(if (dark) "#4B3B22" else "#E8D9B3")
    val badge = if (customCurrent) current else c(if (dark) "#FFC14D" else "#805400")
    return PlanPalette(dark, background, surface, finished, text, secondary, accent, interfaceColor, primary,
        readableInk(c(base?.text ?: "#FFFFFF"), primary), actionSurface, actionBorder, actionIcon, lecture, exercise, pause, current,
        breakBackground, readableInk(pause, breakBackground, listOf(background)), currentBackground, currentTrack,
        appearanceColor(a.lectureBackground, surface), appearanceColor(a.exerciseBackground, surface),
        appearanceColor(a.calendarBackground, surface),
        readableInk(if (customCurrent) current else c(if (dark) "#FFD17A" else "#805400"), currentBackground),
        badge, readableInk(Color.White, badge), if (customCurrent) readableInk(current, currentTrack) else current)
}
