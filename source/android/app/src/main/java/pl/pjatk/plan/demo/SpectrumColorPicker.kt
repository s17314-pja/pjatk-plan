package pl.pjatk.plan.demo

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Slider
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import kotlin.math.roundToInt

internal data class HsvColor(val hue: Float, val saturation: Float, val brightness: Float)
internal fun colorHsv(color: Color): HsvColor {
    val high = maxOf(color.red, color.green, color.blue)
    val low = minOf(color.red, color.green, color.blue)
    val delta = high - low
    val sector = when {
        delta == 0f -> 0f
        high == color.red -> ((color.green - color.blue) / delta) % 6f
        high == color.green -> (color.blue - color.red) / delta + 2f
        else -> (color.red - color.green) / delta + 4f
    }
    return HsvColor((sector * 60f + 360f) % 360f, if (high == 0f) 0f else delta / high, high)
}

/** Full HSV spectrum; all edits remain a draft until the enclosing dialog is saved. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun SpectrumColorPicker(value: String, onChange: (String) -> Unit) {
    val initial = remember { colorHsv(appearanceColor(value, Color.Red)) }
    var hue by rememberSaveable { mutableFloatStateOf(initial.hue) }
    var saturation by rememberSaveable { mutableFloatStateOf(initial.saturation) }
    var brightness by rememberSaveable { mutableFloatStateOf(initial.brightness) }
    var emitted by rememberSaveable { mutableStateOf(value.uppercase()) }
    // HEX/preset changes update the spectrum; our own rounded RGB emissions don't reset a drag.
    LaunchedEffect(value) {
        if (Regex("#[0-9a-fA-F]{6}").matches(value) && value.uppercase() != emitted) {
            val updated = colorHsv(appearanceColor(value, Color.Red))
            if (updated.saturation > 0 && updated.brightness > 0) hue = updated.hue
            saturation = updated.saturation; brightness = updated.brightness; emitted = value.uppercase()
        }
    }
    fun choose(h: Float = hue, s: Float = saturation, v: Float = brightness) {
        hue = h.coerceIn(0f, 359.999f); saturation = s.coerceIn(0f, 1f); brightness = v.coerceIn(0f, 1f)
        val color = Color.hsv(hue, saturation, brightness)
        emitted = "#%02X%02X%02X".format((color.red * 255).roundToInt(),
            (color.green * 255).roundToInt(), (color.blue * 255).roundToInt())
        onChange(emitted)
    }
    val selectPoint by rememberUpdatedState<(Offset, IntSize) -> Unit>({ point, bounds ->
        if (bounds.width > 0 && bounds.height > 0)
            choose(s = point.x / bounds.width, v = 1f - point.y / bounds.height)
    })
    val hueColor = remember(hue) { Color.hsv(hue, 1f, 1f) }
    val hueBrush = remember { Brush.horizontalGradient(listOf(Color.Red, Color.Yellow, Color.Green,
        Color.Cyan, Color.Blue, Color.Magenta, Color.Red)) }
    val saturationBrush = remember(hueColor) { Brush.horizontalGradient(listOf(Color.White, hueColor)) }
    val brightnessBrush = remember { Brush.verticalGradient(listOf(Color.Transparent, Color.Black)) }
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Canvas(Modifier.fillMaxWidth().height(170.dp).testTag("color-spectrum")
            .semantics { contentDescription = "Spektrum koloru; nasycenie i jasność można też ustawić suwakami" }
            .pointerInput(Unit) {
                awaitEachGesture {
                    val down = awaitFirstDown(requireUnconsumed = false)
                    down.consume(); selectPoint(down.position, size)
                    do {
                        val event = awaitPointerEvent()
                        val point = event.changes.firstOrNull { it.id == down.id } ?: break
                        point.consume()
                        if (point.pressed) selectPoint(point.position, size)
                    } while (point.pressed)
                }
            }) {
            drawRect(saturationBrush)
            drawRect(brightnessBrush)
            val center = Offset(saturation * size.width, (1f - brightness) * size.height)
            drawCircle(Color.Black, 7.dp.toPx(), center, style = Stroke(3.dp.toPx()))
            drawCircle(Color.White, 7.dp.toPx(), center, style = Stroke(1.5.dp.toPx()))
        }
        Text("Barwa")
        Slider(hue, { choose(h = it) }, valueRange = 0f..359.999f,
            modifier = Modifier.semantics { contentDescription = "Barwa koloru" },
            track = { Box(Modifier.fillMaxWidth().height(12.dp).background(hueBrush, RoundedCornerShape(6.dp))) })
        Text("Nasycenie: ${(saturation * 100).roundToInt()}%")
        Slider(saturation, { choose(s = it) }, modifier = Modifier.semantics { contentDescription = "Nasycenie koloru" })
        Text("Jasność: ${(brightness * 100).roundToInt()}%")
        Slider(brightness, { choose(v = it) }, modifier = Modifier.semantics { contentDescription = "Jasność koloru" })
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Box(Modifier.size(36.dp).background(Color.hsv(hue, saturation, brightness), RoundedCornerShape(6.dp))
                .border(1.dp, MaterialTheme.colorScheme.outline, RoundedCornerShape(6.dp)).testTag("color-preview"))
            Text("Wybrany kolor: $emitted")
        }
    }
}
