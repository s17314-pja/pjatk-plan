package pl.pjatk.plan.demo

import android.animation.ValueAnimator
import android.database.ContentObserver
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.Settings
import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.*
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.delay
import kotlin.math.*

@Composable
internal fun rememberMotionScale(): Float {
    val context = LocalContext.current
    fun read() = if (!ValueAnimator.areAnimatorsEnabled()) 0f else
        Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f).coerceAtLeast(0f)
    var scale by remember { mutableFloatStateOf(read()) }
    DisposableEffect(context) {
        val observer = object : ContentObserver(Handler(Looper.getMainLooper())) {
            override fun onChange(selfChange: Boolean) { scale = read() }
        }
        context.contentResolver.registerContentObserver(Settings.Global.getUriFor(Settings.Global.ANIMATOR_DURATION_SCALE), false, observer)
        onDispose { context.contentResolver.unregisterContentObserver(observer) }
    }
    return scale
}

internal val LocalWelcomeElapsed = staticCompositionLocalOf<MutableState<Double>?> { null }

/** Only presentation waits. Repository deletion and server verification never await this cover. */
@Composable
internal fun PlanApp(appearance: Appearance, onAppearance: (Appearance) -> Unit, ui: AccountUi, actions: AccountActions) {
    val welcomeElapsed = rememberSaveable { mutableStateOf(4.42) }
    var covering by rememberSaveable { mutableStateOf(false) }
    var started by rememberSaveable { mutableLongStateOf(0L) }
    val opacity = remember { Animatable(1f) }
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val lifecycleState by lifecycle.currentStateFlow.collectAsState()
    val scale = rememberMotionScale()
    LaunchedEffect(ui.logoutInProgress, lifecycleState, scale) {
        if (ui.logoutInProgress) {
            if (!covering) { started = SystemClock.elapsedRealtime(); covering = true }
            opacity.snapTo(1f)
        } else if (covering) {
            val foreground = lifecycleState.isAtLeast(Lifecycle.State.STARTED)
            if (foreground) delay((800L - (SystemClock.elapsedRealtime() - started)).coerceAtLeast(0L))
            val reveal = foreground && scale > 0f
            opacity.snapTo(if (reveal) 0f else 1f)
            covering = false
            if (reveal) opacity.animateTo(1f, tween(180))
        } else opacity.snapTo(1f)
    }
    CompositionLocalProvider(LocalWelcomeElapsed provides welcomeElapsed) {
    Box(Modifier.fillMaxSize().background(Color(0xFF111111))) {
        if (ui.logoutInProgress || covering) {
            BackHandler { /* The local deletion / server logout operation cannot be dismissed. */ }
            WelcomeTheme { LogoutCover(scale) }
        } else {
            Box(Modifier.fillMaxSize().alpha(opacity.value)) {
                key(ui.demo, ui.snapshot.username) { PlanContent(appearance, onAppearance, ui, actions) }
            }
        }
    }
    }
}

@Composable
private fun LogoutCover(scale: Float) {
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    var elapsed by remember { mutableDoubleStateOf(.96) }
    LaunchedEffect(lifecycle, scale) {
        if (scale > 0f) lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            var previous = 0L
            while (true) withFrameNanos { frame ->
                if (previous != 0L) elapsed += (frame - previous) / 1_000_000_000.0 / scale
                previous = frame
            }
        }
    }
    Column(Modifier.fillMaxSize().background(Color(0xFF111111)).safeDrawingPadding().padding(24.dp)
        .semantics { paneTitle = "Wylogowywanie" }, verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally) {
        Canvas(Modifier.size(56.dp)) {
            val unit = minOf(size.width, size.height) / 56f
            drawCircle(Color(0xFFD5243B).copy(alpha = .3f), 22f * unit, style = Stroke(unit))
            val phase = elapsed * 2 * PI / 6
            val point = center + Offset((sin(phase) * 22 * unit).toFloat(), (-cos(phase) * 22 * unit).toFloat())
            drawCircle(Brush.radialGradient(listOf(Color(0xFFEF3545).copy(alpha = .32f), Color.Transparent), point, 12 * unit), 12 * unit, point)
            drawCircle(Color(0xFFFF6470), 2.5f * unit, point)
            drawCircle(Color(0xFFFFD7DB), unit, point)
        }
        Spacer(Modifier.height(16.dp))
        Text("Wylogowywanie…", color = Color(0xFFF5F5F5), fontSize = 17.sp,
            modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite })
    }
}
