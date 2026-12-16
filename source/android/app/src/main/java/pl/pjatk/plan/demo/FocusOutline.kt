package pl.pjatk.plan.demo

import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.composed
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

/** Two-tone keyboard focus remains distinct even on arbitrary saved palettes. */
internal fun Modifier.parityFocusOutline(radius: Dp = 12.dp): Modifier = composed {
    var focused by remember { mutableStateOf(false) }
    onFocusChanged { focused = it.hasFocus }.drawWithContent {
        drawContent()
        if (focused) {
            val inset = 2.dp.toPx()
            val extent = Size((size.width - 2 * inset).coerceAtLeast(0f), (size.height - 2 * inset).coerceAtLeast(0f))
            drawRoundRect(Color(0xFF111111), Offset(inset, inset), extent, CornerRadius(radius.toPx()), style = Stroke(4.dp.toPx()))
            drawRoundRect(Color.White, Offset(inset, inset), extent, CornerRadius(radius.toPx()), style = Stroke(2.dp.toPx()))
        }
    }
}
