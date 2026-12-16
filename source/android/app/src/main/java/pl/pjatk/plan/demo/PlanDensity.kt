package pl.pjatk.plan.demo

import androidx.compose.material3.AlertDialog
import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.Density

// Dialog roots may replace LocalDensity. Preserve the already-scaled value,
// including system font settings, without multiplying it again in child windows.
private val LocalPlanDensity = compositionLocalOf<Density?> { null }

@Composable
internal fun PlanTextScaling(textPercent: Int, content: @Composable () -> Unit) {
    val system = LocalDensity.current
    val scaled = Density(system.density, system.fontScale * textPercent / 100f)
    CompositionLocalProvider(LocalPlanDensity provides scaled, LocalDensity provides scaled, content = content)
}

@Composable
internal fun WithPlanDensity(content: @Composable () -> Unit) {
    val density = LocalPlanDensity.current ?: LocalDensity.current
    CompositionLocalProvider(LocalDensity provides density, content = content)
}

@Composable
internal fun PlanAlertDialog(onDismissRequest: () -> Unit, title: @Composable () -> Unit,
    text: @Composable () -> Unit, confirmButton: @Composable () -> Unit, dismissButton: @Composable () -> Unit) {
    AlertDialog(onDismissRequest = onDismissRequest,
        title = { WithPlanDensity { title() } }, text = { WithPlanDensity { text() } },
        confirmButton = { WithPlanDensity { confirmButton() } }, dismissButton = { WithPlanDensity { dismissButton() } })
}
