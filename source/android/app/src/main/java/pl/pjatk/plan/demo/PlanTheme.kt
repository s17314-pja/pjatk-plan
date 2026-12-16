package pl.pjatk.plan.demo

import android.app.Activity
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalView
import androidx.core.view.WindowCompat

internal val LocalPlanPalette = staticCompositionLocalOf { planPalette(defaultAppearance(), false) }

@Composable
internal fun PlanTheme(appearance: Appearance, content: @Composable () -> Unit) {
    val dark = isSystemInDarkTheme()
    val palette = remember(appearance, dark) { planPalette(appearance, dark) }
    val colors = remember(palette) {
    val base = if (palette.dark) darkColorScheme() else lightColorScheme()
    base.copy(primary = palette.accent, onPrimary = readableInk(Color.White, palette.accent),
        background = palette.background, surface = palette.surface, surfaceContainer = palette.surface,
        surfaceContainerHigh = palette.surface, surfaceContainerHighest = palette.actionSurface,
        onBackground = palette.text, onSurface = palette.text, onSurfaceVariant = palette.secondary,
        secondaryContainer = palette.actionSurface, onSecondaryContainer = palette.actionIcon,
        outline = palette.actionBorder, outlineVariant = palette.actionBorder,
        error = readableInk(Color(0xFFE5484D), palette.surface))
    }
    val view = LocalView.current
    SideEffect {
        (view.context as? Activity)?.window?.let { window ->
            WindowCompat.getInsetsController(window, view).apply {
                isAppearanceLightStatusBars = !palette.dark
                isAppearanceLightNavigationBars = !palette.dark
            }
        }
    }
    CompositionLocalProvider(LocalPlanPalette provides palette) { MaterialTheme(colorScheme = colors, content = content) }
}
