package pl.pjatk.plan.demo

import androidx.compose.animation.core.withInfiniteAnimationFrameNanos
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.*
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlin.math.*

@Composable
internal fun WelcomeTheme(content: @Composable () -> Unit) {
    PlanTheme(Appearance(theme = "dark", interfaceAccent = "#D5243B"), content)
}

@Composable
internal fun WelcomeScreen(ui: AccountUi, actions: AccountActions, initialUsername: String = "",
    initialRemember: Boolean = true, onDismiss: (() -> Unit)? = null) {
    // Credentials deliberately never enter rememberSaveable, a Bundle, logs or previews.
    var username by remember { mutableStateOf(initialUsername) }
    var password by remember { mutableStateOf("") }
    var rememberPassword by remember { mutableStateOf(initialRemember) }
    var visible by remember { mutableStateOf(false) }
    var about by rememberSaveable { mutableStateOf(false) }
    var retry by remember { mutableStateOf(false) }
    var forget by remember { mutableStateOf(false) }
    var attempted by remember { mutableStateOf(false) }
    val usernameFocus = remember { FocusRequester() }
    val passwordFocus = remember { FocusRequester() }
    val keyboard = LocalSoftwareKeyboardController.current
    val focus = LocalFocusManager.current
    val canLogin = !ui.busy && !ui.storageError && !ui.snapshot.logoutPending
    fun submit() {
        if (!canLogin) return
        attempted = true
        if (username.isBlank()) { usernameFocus.requestFocus(); return }
        if (password.isEmpty()) { passwordFocus.requestFocus(); return }
        val submitted = password
        password = ""; visible = false; attempted = false
        keyboard?.hide(); focus.clearFocus()
        actions.login(username.trim(), submitted, rememberPassword)
    }
    val fieldColors = OutlinedTextFieldDefaults.colors(
        focusedContainerColor = Color(0xFF292E37), unfocusedContainerColor = Color(0xFF292E37),
        disabledContainerColor = Color(0xFF292E37), errorContainerColor = Color(0xFF292E37),
        focusedBorderColor = Color(0xFFD5243B), unfocusedBorderColor = Color(0xFF525D6D),
        cursorColor = Color(0xFF5895FF), focusedTextColor = Color(0xFFF5F5F5), unfocusedTextColor = Color(0xFFF5F5F5))
    Scaffold(containerColor = Color(0xFF111111)) { padding ->
        BoxWithConstraints(Modifier.fillMaxSize().padding(padding).consumeWindowInsets(padding).imePadding()) {
            // Existing spacing plus the adaptive 8–24 dp added in JS 3.19.1.
            val extraTop = (((maxHeight.value - 400f) * .08f).coerceIn(4f, 16f) +
                ((maxHeight.value - 400f) * .08f).coerceIn(8f, 24f)).dp
            val baseTop = (12.dp - padding.calculateTopPadding()).coerceAtLeast(0.dp)
            Column(Modifier.fillMaxSize(), horizontalAlignment = Alignment.CenterHorizontally) {
                Column(Modifier.weight(1f).widthIn(max = 440.dp).fillMaxWidth()
                    .verticalScroll(rememberScrollState()).padding(horizontal = 16.dp).padding(top = baseTop + extraTop, bottom = 12.dp),
                    horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(14.dp)) {
                    WelcomeBrand(animated = !about)
                    Column(Modifier.fillMaxWidth()
                        .background(Color(0xFF202020), androidx.compose.foundation.shape.RoundedCornerShape(20.dp))
                        .padding(10.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("Login PJATK", fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
                        OutlinedTextField(username, { username = it.take(256) }, placeholder = { Text("Login PJATK (np. s12345)") },
                            enabled = !ui.busy, singleLine = true, colors = fieldColors,
                            shape = androidx.compose.foundation.shape.RoundedCornerShape(12.dp),
                            isError = attempted && username.isBlank(),
                            supportingText = if (attempted && username.isBlank()) {{ Text("Wpisz login PJATK") }} else null,
                            modifier = Modifier.fillMaxWidth().focusRequester(usernameFocus)
                                .semantics { contentDescription = "Login PJATK" },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email, autoCorrectEnabled = false, imeAction = ImeAction.Next),
                            keyboardActions = KeyboardActions(onNext = { passwordFocus.requestFocus() }))
                        Text("Hasło", fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
                        OutlinedTextField(password, { password = it.take(4096) }, placeholder = { Text("Wpisz hasło") },
                            enabled = !ui.busy, singleLine = true, colors = fieldColors,
                            shape = androidx.compose.foundation.shape.RoundedCornerShape(12.dp),
                            isError = attempted && password.isEmpty(),
                            supportingText = if (attempted && password.isEmpty()) {{ Text("Wpisz hasło") }} else null,
                            modifier = Modifier.fillMaxWidth().focusRequester(passwordFocus).semantics { contentDescription = "Hasło" },
                            visualTransformation = if (visible) VisualTransformation.None else PasswordVisualTransformation(),
                            trailingIcon = { IconButton(onClick = { visible = !visible }, enabled = !ui.busy,
                                modifier = Modifier.semantics { stateDescription = if (visible) "Hasło widoczne" else "Hasło ukryte" }) {
                                Icon(painterResource(R.drawable.ic_eye), if (visible) "Ukryj hasło" else "Pokaż hasło", Modifier.size(22.dp))
                            } },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Go),
                            keyboardActions = KeyboardActions(onGo = { submit() }))
                        Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).toggleable(rememberPassword, enabled = !ui.busy,
                            role = Role.Checkbox, onValueChange = { rememberPassword = it }), verticalAlignment = Alignment.CenterVertically) {
                            Checkbox(rememberPassword, null, enabled = !ui.busy,
                                colors = CheckboxDefaults.colors(checkedColor = Color(0xFFD5243B), checkmarkColor = Color.White))
                            Text("Zapamiętaj hasło", Modifier.weight(1f), fontSize = 14.sp)
                        }
                        if (ui.message.isNotBlank()) Text(notificationText(ui.message), fontSize = 13.sp,
                            modifier = Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite })
                        if (ui.busy) LinearProgressIndicator(Modifier.fillMaxWidth())
                        when {
                            ui.storageError -> TextButton(onClick = actions.load) { Text("Ponów odczyt danych") }
                            ui.snapshot.logoutPending -> {
                                Text("Konto i plan usunięto lokalnie. Wylogowanie serwera wymaga potwierdzenia", fontSize = 13.sp)
                                TextButton(onClick = { retry = true }, enabled = !ui.busy) { Text("Ponów wylogowanie") }
                                TextButton(onClick = { forget = true }, enabled = !ui.busy) { Text("Usuń ostrzeżenie") }
                            }
                            else -> {
                                Button(onClick = { submit() }, enabled = canLogin,
                                    shape = androidx.compose.foundation.shape.RoundedCornerShape(10.dp),
                                    modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                                    colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFD5243B), contentColor = Color.White)) {
                                    Text("Zaloguj i pobierz plan", fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
                                }
                                Text("Logowanie bezpośrednio do PJATK", Modifier.fillMaxWidth(),
                                    textAlign = TextAlign.Center, fontSize = 12.sp, color = Color(0xFFAAAAAA))
                            }
                        }
                        onDismiss?.let { dismiss -> TextButton(onClick = { password = ""; dismiss() },
                            modifier = Modifier.fillMaxWidth(), enabled = !ui.busy) {
                            Text(if (ui.snapshot.events.isNotEmpty() || ui.snapshot.syncedAt != null) "Wróć do zapisanego planu" else "Anuluj")
                        } }
                    }
                    if (onDismiss == null && ui.snapshot.username == null && !ui.storageError && !ui.snapshot.logoutPending) {
                        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            OutlinedButton(
                                onClick = {
                                    password = ""
                                    visible = false
                                    keyboard?.hide()
                                    focus.clearFocus()
                                    actions.enterDemo()
                                },
                                enabled = canLogin,
                                modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                                shape = androidx.compose.foundation.shape.RoundedCornerShape(10.dp),
                                border = BorderStroke(1.dp, Color(0xFF525D6D)),
                                colors = ButtonDefaults.outlinedButtonColors(
                                    containerColor = Color(0xFF292E37),
                                    contentColor = Color(0xFFF5F5F5),
                                    disabledContainerColor = Color(0xFF202020)
                                )
                            ) {
                                Text("Zobacz wersję demo", fontSize = 16.sp,
                                    fontWeight = FontWeight.SemiBold, textAlign = TextAlign.Center)
                            }
                            Text("Przykładowy plan. Bez logowania i połączenia z uczelnią", Modifier.fillMaxWidth(),
                                textAlign = TextAlign.Center, fontSize = 12.sp, color = Color(0xFFAAAAAA))
                        }
                    }
                }
                Box(Modifier.widthIn(max = 420.dp).fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp)) {
                    Text("Nieoficjalna aplikacja studencka", Modifier.fillMaxWidth().align(Alignment.Center)
                        .padding(horizontal = 48.dp), textAlign = TextAlign.Center, fontSize = 11.sp,
                        color = Color(0xFFAAAAAA))
                    IconButton(onClick = { keyboard?.hide(); focus.clearFocus(); about = true }, modifier = Modifier.align(Alignment.CenterEnd)) {
                        Icon(painterResource(R.drawable.ic_info), "O aplikacji", Modifier.size(18.dp), tint = Color(0xFFAAAAAA))
                    }
                }
            }
        }
    }
    if (about) AboutSheet { about = false }
    if (retry) LogoutConfirmation(true, { retry = false }, { retry = false; actions.retryLogout() })
    if (forget) PlanAlertDialog(onDismissRequest = { forget = false }, title = { Text("Usunąć ostrzeżenie?") },
        text = { Text("Usuniemy bilet ponowienia. Nie oznacza to potwierdzenia wylogowania z serwera") },
        confirmButton = { TextButton(onClick = { forget = false; actions.forgetWarning() }) { Text("Usuń lokalnie") } },
        dismissButton = { TextButton(onClick = { forget = false }) { Text("Anuluj") } })
}

@Composable
private fun WelcomeBrand(animated: Boolean) {
    val durationScale = rememberMotionScale()
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val fallbackClock = remember { mutableStateOf(4.42) }
    var elapsed by (LocalWelcomeElapsed.current ?: fallbackClock)
    LaunchedEffect(lifecycle, animated, durationScale) {
        if (animated && durationScale > 0) lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) {
            var previous = 0L
            while (true) withInfiniteAnimationFrameNanos { frame ->
                if (previous != 0L) elapsed = (elapsed + (frame - previous) / 1_000_000_000.0 / durationScale) % 104.0
                previous = frame
            }
        }
    }
    val path = remember { Path().apply {
        moveTo(-20f, 68f); lineTo(22f, 68f); quadraticTo(38f, 68f, 38f, 56f)
        lineTo(38f, 24f); quadraticTo(38f, 8f, 54f, 8f); lineTo(306f, 8f)
        quadraticTo(322f, 8f, 322f, 24f); lineTo(322f, 56f)
        quadraticTo(322f, 68f, 338f, 68f); lineTo(380f, 68f)
    } }
    val measure = remember(path) { PathMeasure().apply { setPath(path, false) } }
    Box(Modifier.fillMaxWidth().heightIn(min = 40.dp), contentAlignment = Alignment.Center) {
        Canvas(Modifier.matchParentSize()) {
            val factor = minOf((size.width + 32.dp.toPx()) / 360f, (size.height + 32.dp.toPx()) / 80f)
            translate((size.width - 360f * factor) / 2f, (size.height - 80f * factor) / 2f) {
            scale(factor, factor, pivot = androidx.compose.ui.geometry.Offset.Zero) {
                drawPath(path, Color(0xFFD5243B).copy(alpha = .3f), style = Stroke(1.15f))
                drawLine(Color(0xFFD5243B).copy(alpha = .18f), androidx.compose.ui.geometry.Offset(108f, -10f), androidx.compose.ui.geometry.Offset(108f, 8f), 1.15f)
                drawLine(Color(0xFFD5243B).copy(alpha = .18f), androidx.compose.ui.geometry.Offset(252f, 8f), androidx.compose.ui.geometry.Offset(252f, -10f), 1.15f)
                if (durationScale > 0) {
                    val progress = (elapsed % 26.0 / 26.0).toFloat()
                    val pulse = ((1 - cos(elapsed * 2 * PI / 8)) / 2).toFloat()
                    val position = measure.getPosition(measure.length * progress)
                    val fade = minOf(progress / .07f, (1 - progress) / .07f, 1f).coerceAtLeast(0f)
                    val radius = 8f + 5f * pulse
                    drawCircle(Brush.radialGradient(listOf(Color(0xFFEF3545).copy(alpha = fade * .4f), Color.Transparent), position, radius), radius, position)
                    drawCircle(Color(0xFFFF6470).copy(alpha = fade * (.65f + .35f * pulse)), 2.3f + pulse, position)
                    drawCircle(Color(0xFFFFD7DB).copy(alpha = fade), 1f, position)
                }
            }
        }
        }
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Image(painterResource(R.drawable.welcome_logo), null, Modifier.size(40.dp))
            Text("PJATK Plan", Modifier.semantics { heading() }, fontSize = 18.sp, fontWeight = FontWeight.Bold)
        }
    }
}
