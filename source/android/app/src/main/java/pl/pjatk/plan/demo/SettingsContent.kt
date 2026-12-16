package pl.pjatk.plan.demo

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.text.intl.LocaleList
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

private data class SettingColor(val key: String, val label: String, val color: Color)

@Composable
fun SettingsContent(appearance: Appearance, onAppearance: (Appearance) -> Unit,
    accountContent: @Composable () -> Unit, onClose: () -> Unit) {
    var colorTarget by rememberSaveable { mutableStateOf<String?>(null) }
    var about by rememberSaveable { mutableStateOf(false) }
    var skinStatus by rememberSaveable { mutableStateOf("") }
    val settingsScroll = rememberScrollState()
    var interfaceExpanded by rememberSaveable { mutableStateOf(false) }
    var customEntry by remember { mutableIntStateOf(0) }
    val interfaceFocus = remember { FocusRequester() }
    val interfaceBring = remember { BringIntoViewRequester() }
    LaunchedEffect(customEntry) {
        if (customEntry > 0) {
            withFrameNanos { }
            interfaceFocus.requestFocus()
            interfaceBring.bringIntoView()
        }
    }
    val p = remember(appearance) { planPalette(appearance, false) }
    val text = readableInk(p.text, p.surface)
    val secondary = readableInk(p.secondary, p.surface)
    val colors = listOf(
        SettingColor("background", "Tło aplikacji", p.background),
        SettingColor("buttonBackground", "Tło przycisków", p.actionSurface),
        SettingColor("calendarBackground", "Tło kalendarza", p.calendarBackground),
        SettingColor("interface", "Akcent i ikony", p.interfaceColor),
        SettingColor("lectureBackground", "Tło wykładów", p.lectureBackground),
        SettingColor("lecture", "Pasek wykładów", p.lecture),
        SettingColor("exerciseBackground", "Tło ćwiczeń", p.exerciseBackground),
        SettingColor("exercise", "Pasek ćwiczeń", p.exercise),
        SettingColor("current", "Trwające zajęcia", p.current),
        SettingColor("pause", "Przerwy", p.pause))
    val groups = listOf("Interfejs" to colors.take(4), "Kafelki zajęć" to colors.drop(4).take(4),
        "Wyróżnienia" to colors.drop(8))
    fun selectSkin(id: String) {
        colorTarget = null; skinStatus = ""; onAppearance(appearance.selectSkin(id))
        if (id == "custom") { interfaceExpanded = true; customEntry++ }
    }
    Column(Modifier.fillMaxWidth().heightIn(max = LocalConfiguration.current.screenHeightDp.dp * .85f)) {
        Row(Modifier.fillMaxWidth().background(p.surface).padding(horizontal = 16.dp).padding(top = 8.dp, bottom = 4.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("Ustawienia", Modifier.weight(1f).semantics { heading() },
                fontSize = 16.sp, fontWeight = FontWeight.SemiBold, color = text)
            Box(Modifier.heightIn(min = 48.dp), contentAlignment = Alignment.Center) {
                Surface(onClick = onClose, enabled = !about, color = p.primary,
                    modifier = if (about) Modifier.alpha(0f).clearAndSetSemantics { } else Modifier,
                    contentColor = p.primaryInk, shape = CircleShape) {
                    Text("Gotowe", Modifier.padding(horizontal = 12.dp, vertical = 7.dp),
                        fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                }
            }
        }
        Column(Modifier.weight(1f, fill = false).fillMaxWidth()
            .verticalScroll(settingsScroll)
            .padding(horizontal = 16.dp).padding(bottom = 24.dp)) {
            Row(Modifier.fillMaxWidth().heightIn(min = 48.dp)
                .toggleable(appearance.showBreaks, role = Role.Checkbox,
                    onValueChange = { onAppearance(appearance.copy(showBreaks = it)) })
                .semantics { contentDescription = "Pokazuj przerwy" }, verticalAlignment = Alignment.CenterVertically) {
                Text("Pokazuj przerwy", Modifier.weight(1f), fontSize = 14.sp, color = text)
                Checkbox(appearance.showBreaks, null)
            }
            Row(Modifier.fillMaxWidth().heightIn(min = 48.dp)
                .toggleable(appearance.showLecturers, role = Role.Checkbox,
                    onValueChange = { onAppearance(appearance.copy(showLecturers = it)) })
                .semantics { contentDescription = "Pokazuj prowadzących" }, verticalAlignment = Alignment.CenterVertically) {
                Text("Pokazuj prowadzących", Modifier.weight(1f), fontSize = 14.sp, color = text)
                Checkbox(appearance.showLecturers, null)
            }
            Text("Rozmiar tekstu", Modifier.padding(top = 12.dp, bottom = 6.dp), fontSize = 14.sp, color = text)
            TextSizeDropdown(appearance.textPercent) { onAppearance(appearance.copy(textPercent = it)) }
            Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState())
                .padding(top = 20.dp, bottom = 12.dp),
                horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("Wygląd aplikacji", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = text, maxLines = 1)
                Text(buildAnnotatedString {
                    val selectedSkin = appearanceSkins.find { it.id == appearance.skin }
                    append(if (appearance.skin == "custom") "Własna" else selectedSkin?.name ?: "Kitsune")
                    selectedSkin?.japanese?.let { japanese ->
                        append(" · ")
                        withStyle(SpanStyle(localeList = LocaleList("ja-JP"))) { append("$japanese（${selectedSkin.reading}）") }
                    }
                }, fontSize = 13.sp, color = secondary, maxLines = 1)
            }
            Column(verticalArrangement = Arrangement.spacedBy(7.dp)) {
                appearanceSkins.chunked(3).forEach { row ->
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(7.dp)) {
                        row.forEach { skin ->
                            SkinChoice(skin.id, skin.name, skin.icon, skin.saved, appearance.skin == skin.id,
                                Modifier.weight(1f), onClick = { selectSkin(skin.id) })
                        }
                    }
                }
            }
            SkinChoice("custom", "Własna", R.drawable.skin_custom,
                appearance.customSkin ?: SavedSkin(appearance.theme, appearance.colorValues(), appearance.baseSkin),
                appearance.skin == "custom", Modifier.fillMaxWidth().padding(top = 10.dp),
                empty = appearance.customSkin == null, onClick = { selectSkin("custom") })
            val status = if (appearance.edited) "Niezapisane zmiany kolorów" else skinStatus
            if (status.isNotBlank()) Text(status, Modifier.padding(vertical = 8.dp)
                .semantics { liveRegion = LiveRegionMode.Polite }, fontSize = 13.sp, color = secondary)
            groups.forEach { (group, settings) ->
                var otherExpanded by rememberSaveable(group) { mutableStateOf(false) }
                val expanded = if (group == "Interfejs") interfaceExpanded else otherExpanded
                HorizontalDivider(Modifier.padding(top = 5.dp), color = p.actionBorder)
                Row(Modifier.fillMaxWidth().heightIn(min = 48.dp)
                    .then(if (group == "Interfejs") Modifier.bringIntoViewRequester(interfaceBring).focusRequester(interfaceFocus) else Modifier).parityFocusOutline(6.dp)
                    .clickable(role = Role.Button) {
                        if (group == "Interfejs") interfaceExpanded = !expanded else otherExpanded = !expanded
                    }
                    .semantics { stateDescription = if (expanded) "Rozwinięte" else "Zwinięte" }
                    .padding(vertical = 12.dp), verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text(group, Modifier.weight(1f), fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = text)
                    SettingsChevron(expanded, secondary)
                }
                if (expanded) settings.forEach { setting ->
                    Row(Modifier.fillMaxWidth().heightIn(min = 52.dp)
                        .clip(RoundedCornerShape(6.dp)).clickable(role = Role.Button) { colorTarget = setting.key }
                        .semantics(mergeDescendants = true) { contentDescription = "${setting.label}, ${colorHex(setting.color)}" }
                        .padding(bottom = 8.dp), verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        Text(setting.label, Modifier.weight(1f), fontSize = 14.sp, color = text)
                        Box(Modifier.width(56.dp).height(44.dp).clip(RoundedCornerShape(8.dp))
                            .background(setting.color).border(1.dp, p.actionBorder, RoundedCornerShape(8.dp)))
                    }
                }
            }
            if (appearance.skin != "custom" || appearance.edited) {
                TextButton(onClick = {
                    val existed = appearance.customSkin != null
                    onAppearance(appearance.saveCustom())
                    skinStatus = if (existed) "Własna skórka nadpisana" else "Własna skórka zapisana"
                }, modifier = Modifier.fillMaxWidth().padding(vertical = 12.dp).heightIn(min = 48.dp),
                    shape = RoundedCornerShape(10.dp),
                    colors = ButtonDefaults.textButtonColors(containerColor = p.actionSurface,
                        contentColor = readableInk(p.text, p.actionSurface)), contentPadding = PaddingValues(10.dp)) {
                    Text(if (appearance.customSkin == null) "Zapisz jako własną skórkę" else "Nadpisz własną skórkę", fontSize = 14.sp)
                }
            }
            Spacer(Modifier.height(8.dp))
            accountContent()
            HorizontalDivider(Modifier.padding(top = 12.dp), color = p.actionBorder)
            Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable(role = Role.Button) { about = true }
                .padding(vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("O aplikacji", Modifier.weight(1f), fontSize = 14.sp, color = text)
                SettingsChevron(false, secondary)
            }
        }
    }
    if (about) AboutSheet(returnToSettings = true) { about = false }
    colorTarget?.let { target ->
        val setting = colors.find { it.key == target } ?: return@let
        var hex by rememberSaveable(target) { mutableStateOf(colorHex(setting.color)) }
        val valid = Regex("#[0-9a-fA-F]{6}").matches(hex)
        PlanAlertDialog(onDismissRequest = { colorTarget = null }, title = { Text("Kolor: ${setting.label}") }, text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text("Wybierz kolor lub wpisz kod. Kolor tekstu dopasujemy do kontrastu")
                SpectrumColorPicker(hex) { hex = it }
                FlowRow(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    listOf("#245DC1", "#21863C", "#8B5E0B", "#A33BB5", "#C43D3D", "#FFFFFF", "#000000").forEach { color ->
                        Box(Modifier.size(48.dp).clickable(role = Role.Button) { hex = color }
                            .semantics { contentDescription = "Wybierz kolor $color" }.padding(9.dp)
                            .background(appearanceColor(color, Color.Gray), CircleShape))
                    }
                }
                OutlinedTextField(value = hex, onValueChange = { hex = it.trim().take(7) }, label = { Text("Kod koloru #RRGGBB") },
                    singleLine = true, isError = !valid, supportingText = { if (!valid) Text("Wpisz # i sześć cyfr szesnastkowych") })
            }
        }, confirmButton = { TextButton(enabled = valid, onClick = {
            val value = hex.uppercase()
            onAppearance((when (target) {
                "lecture" -> appearance.copy(lecture = value)
                "exercise" -> appearance.copy(exercise = value)
                "pause" -> appearance.copy(pause = value)
                "current" -> appearance.copy(current = value)
                "interface" -> appearance.copy(interfaceAccent = value)
                "lectureBackground" -> appearance.copy(lectureBackground = value)
                "exerciseBackground" -> appearance.copy(exerciseBackground = value)
                "buttonBackground" -> appearance.copy(buttonBackground = value)
                "calendarBackground" -> appearance.copy(calendarBackground = value)
                else -> appearance.copy(theme = "custom", background = value)
            }).copy(edited = true))
            skinStatus = ""; colorTarget = null
        }) { Text("Zapisz") } }, dismissButton = { TextButton(onClick = { colorTarget = null }) { Text("Anuluj") } })
    }
}

@Composable
private fun SkinChoice(id: String, name: String, icon: Int, saved: SavedSkin?, selected: Boolean,
    modifier: Modifier = Modifier, enabled: Boolean = true, empty: Boolean = false, onClick: () -> Unit) {
    val background = appearanceColor(saved?.colors?.get("background"),
        if (saved?.theme == "light") Color(0xFFF2F2F7) else Color(0xFF151719))
    val ink = readableInk(appearanceColor(saved?.colors?.get("interface"), Color(0xFF5895FF)), background)
    val border = if (selected) ink else mixColor(background, readableInk(Color.White, background), .25f)
    val shape = RoundedCornerShape(12.dp)
    val brush = if (id == "jednorozec") Brush.linearGradient(
        0f to appearanceColor(saved?.colors?.get("lectureBackground"), background),
        .55f to background, 1f to appearanceColor(saved?.colors?.get("exerciseBackground"), background))
        else Brush.linearGradient(listOf(background, background))
    Surface(selected = selected, onClick = onClick, enabled = enabled, shape = shape,
        color = Color.Transparent, contentColor = ink, border = if (!empty || selected) BorderStroke(if (selected) 3.dp else 1.dp, border) else null,
        modifier = modifier.heightIn(min = 48.dp).parityFocusOutline(12.dp).alpha(if (enabled) 1f else .6f)
            .drawWithContent {
                drawContent()
                if (empty && !selected) {
                    val stroke = 1.dp.toPx()
                    drawRoundRect(border, topLeft = androidx.compose.ui.geometry.Offset(stroke / 2, stroke / 2),
                        size = androidx.compose.ui.geometry.Size(size.width - stroke, size.height - stroke),
                        cornerRadius = androidx.compose.ui.geometry.CornerRadius(12.dp.toPx()),
                        style = Stroke(stroke, pathEffect = PathEffect.dashPathEffect(floatArrayOf(6.dp.toPx(), 4.dp.toPx()))))
                }
            }.semantics { contentDescription = if (id == "custom") (if (empty) "Własna skórka — utwórz z bieżących kolorów" else "Własna skórka") else "Skórka $name" }) {
        Row(Modifier.background(brush).padding(horizontal = 8.dp, vertical = 10.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
            verticalAlignment = Alignment.CenterVertically) {
            Icon(painterResource(icon), null, Modifier.size(24.dp))
        }
    }
}

@Composable
private fun TextSizeDropdown(percent: Int, onPercent: (Int) -> Unit) {
    val p = LocalPlanPalette.current
    var expanded by remember { mutableStateOf(false) }
    val label = if (percent == 100) "Standardowy" else "$percent%"
    Box(Modifier.fillMaxWidth()) {
        Surface(onClick = { expanded = true }, color = p.actionSurface, shape = RoundedCornerShape(8.dp),
            border = BorderStroke(1.dp, p.actionBorder), modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)
                .semantics { contentDescription = "Rozmiar tekstu: $label"; stateDescription = "$percent%" }) {
            Row(Modifier.padding(horizontal = 10.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                Text(label, Modifier.weight(1f), fontSize = 14.sp, color = readableInk(p.text, p.actionSurface))
                SettingsChevron(true, p.actionIcon)
            }
        }
        DropdownMenu(expanded, onDismissRequest = { expanded = false }) {
            WithPlanDensity {
                listOf(100, 125, 150, 200).forEach { value ->
                    DropdownMenuItem(text = { Text(if (value == 100) "Standardowy" else "$value%") },
                        onClick = { expanded = false; onPercent(value) },
                        modifier = Modifier.heightIn(min = 48.dp).semantics { selected = percent == value })
                }
            }
        }
    }
}

@Composable
private fun SettingsChevron(expanded: Boolean, color: Color) {
    Canvas(Modifier.size(16.dp).rotate(if (expanded) 90f else 0f)) {
        val path = Path().apply {
            moveTo(size.width * 9f / 24f, size.height * 5f / 24f)
            lineTo(size.width * 16f / 24f, size.height / 2f)
            lineTo(size.width * 9f / 24f, size.height * 19f / 24f)
        }
        drawPath(path, color, style = Stroke(size.width * 1.8f / 24f, cap = StrokeCap.Round, join = StrokeJoin.Round))
    }
}
