package pl.pjatk.plan.demo

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import java.time.LocalDate
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** Compact visible controls retain the 48 dp Android touch target. */
@Composable
internal fun PlanPill(label: String, onClick: () -> Unit) {
    val p = LocalPlanPalette.current
    PressFeedback { interaction, feedback ->
    Box(feedback.heightIn(min = 48.dp), contentAlignment = Alignment.Center) {
        Surface(onClick = onClick, interactionSource = interaction, color = p.primary, contentColor = p.primaryInk, shape = CircleShape) {
            Text(label, Modifier.padding(horizontal = 10.dp, vertical = 7.dp), fontSize = 13.sp)
        }
    } }
}

@Composable
internal fun PlanIconButton(icon: ImageVector, label: String, onClick: () -> Unit, enabled: Boolean = true) {
    val p = LocalPlanPalette.current
    PressFeedback { interaction, feedback ->
    IconButton(onClick = onClick, enabled = enabled, interactionSource = interaction, modifier = feedback.size(48.dp).parityFocusOutline(9.dp)) {
        Surface(color = p.actionSurface, shape = RoundedCornerShape(9.dp), border = BorderStroke(1.dp, p.actionBorder)) {
            Box(Modifier.size(32.dp), contentAlignment = Alignment.Center) {
                Icon(icon, contentDescription = label, modifier = Modifier.size(16.dp),
                    tint = if (enabled) p.actionIcon else p.actionIcon.copy(alpha = .38f))
            }
        }
    } }
}

/** Resource overload keeps the canonical Scriptable outlines, not Material substitutions. */
@Composable
internal fun PlanIconButton(icon: Int, label: String, onClick: () -> Unit, enabled: Boolean = true) {
    val p = LocalPlanPalette.current
    PressFeedback { interaction, feedback ->
    IconButton(onClick = onClick, enabled = enabled, interactionSource = interaction, modifier = feedback.size(48.dp).parityFocusOutline(9.dp)) {
        Surface(color = p.actionSurface, shape = RoundedCornerShape(9.dp), border = BorderStroke(1.dp, p.actionBorder)) {
            Box(Modifier.size(32.dp), contentAlignment = Alignment.Center) {
                Icon(painterResource(icon), contentDescription = label, modifier = Modifier.size(16.dp),
                    tint = if (enabled) p.actionIcon else p.actionIcon.copy(alpha = .38f))
            }
        }
    } }
}

@Composable
internal fun PlanViewToggle(weekly: Boolean, onClick: () -> Unit) {
    val p = LocalPlanPalette.current
    PressFeedback { interaction, feedback ->
    IconButton(onClick = onClick, interactionSource = interaction, modifier = feedback.size(48.dp).parityFocusOutline(9.dp).semantics {
        stateDescription = if (weekly) "Widok tygodnia" else "Widok dnia"
    }) {
        Surface(color = p.actionSurface, shape = RoundedCornerShape(9.dp), border = BorderStroke(1.dp, p.actionBorder)) {
            Box(Modifier.size(32.dp), contentAlignment = Alignment.Center) {
                Icon(painterResource(if (weekly) R.drawable.ic_view_day else R.drawable.ic_view_week),
                    contentDescription = if (weekly) "Plan tygodnia. Pokaż dzień" else "Plan dnia. Pokaż tydzień",
                    modifier = Modifier.size(16.dp), tint = p.actionIcon)
            }
        }
    } }
}

/** Measure both labels so changing mode does not change the navigation row's height. */
@Composable
internal fun PlanDateLabel(selected: LocalDate, dayTarget: LocalDate, weekly: Boolean, modifier: Modifier = Modifier) {
    Box(modifier, contentAlignment = Alignment.Center) {
        Text(dayTarget.format(DayLabel),
            Modifier.then(if (weekly) Modifier.alpha(0f).clearAndSetSemantics { } else Modifier),
            textAlign = TextAlign.Center, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
        Text(weekRangeLabel(selected),
            Modifier.then(if (!weekly) Modifier.alpha(0f).clearAndSetSemantics { } else Modifier),
            textAlign = TextAlign.Center, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
    }
}
