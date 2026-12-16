package pl.pjatk.plan.demo

import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.LocalRippleConfiguration
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha

/** Short press feedback; keyboard focus outlines and selection state stay intact. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun PressFeedback(content: @Composable (MutableInteractionSource, Modifier) -> Unit) {
    val source = remember { MutableInteractionSource() }
    val pressed by source.collectIsPressedAsState()
    CompositionLocalProvider(LocalRippleConfiguration provides null) {
        content(source, Modifier.alpha(if (pressed) .65f else 1f))
    }
}
