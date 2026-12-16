package pl.pjatk.plan.demo

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

@Composable
internal fun SettingsAccountControls(ui: AccountUi, onLogin: (String, String, Boolean) -> Unit, onRefresh: (Boolean) -> Unit,
                    onLogout: () -> Unit, onRetry: () -> Unit, onForget: () -> Unit, onReload: () -> Unit,
                    onReturnToPlan: () -> Unit = {}) {
    var login by rememberSaveable { mutableStateOf(false) }
    var retry by rememberSaveable { mutableStateOf(false) }
    var logout by rememberSaveable { mutableStateOf(false) }
    var forget by rememberSaveable { mutableStateOf(false) }
    var empty by rememberSaveable { mutableStateOf(false) }
    var refreshRequested by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(ui.busy, ui.snapshot.needsLogin, ui.snapshot.hasRememberedPassword) {
        if (refreshRequested && !ui.busy) {
            if (ui.snapshot.needsLogin && !ui.snapshot.hasRememberedPassword) login = true
            refreshRequested = false
        }
    }
    val snapshot = ui.snapshot
    val action: @Composable (String, Boolean, () -> Unit) -> Unit = { label, enabled, click ->
        TextButton(onClick = click, enabled = enabled,
            modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
            contentPadding = PaddingValues(vertical = 10.dp),
            colors = ButtonDefaults.textButtonColors(contentColor = MaterialTheme.colorScheme.onSurface)) {
            Text(label, Modifier.weight(1f))
        }
    }
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(2.dp)) {
        if (snapshot.username != null) {
            Text("Konto: " + snapshot.username, style = MaterialTheme.typography.labelLarge)
        }
        when {
            ui.storageError -> action("Ponów odczyt danych", true, onReload)
            snapshot.logoutPending -> {
                if (ui.message.isNotBlank())
                    Text(notificationText(ui.message), style = MaterialTheme.typography.bodySmall)
                Text("Plan i konto usunięto lokalnie. Wylogowanie serwera wymaga potwierdzenia",
                    style = MaterialTheme.typography.bodySmall)
                action("Ponów wylogowanie", !ui.busy) { retry = true }
                action("Usuń ostrzeżenie", !ui.busy) { forget = true }
            }
            snapshot.username == null -> Button(onClick = { login = true }, enabled = !ui.busy, modifier = Modifier.fillMaxWidth()) {
                Text("Zaloguj do PJATK")
            }
            else -> {
                if (snapshot.needsLogin && !snapshot.hasRememberedPassword)
                    action("Zaloguj ponownie", !ui.busy) { login = true }
                if (ui.emptyOffered) action("Przyjmij pusty plan", !ui.busy) { empty = true }
                PressFeedback { interaction, feedback ->
                    TextButton(onClick = { logout = true }, interactionSource = interaction,
                        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).parityFocusOutline(),
                        contentPadding = PaddingValues(vertical = 10.dp),
                        colors = ButtonDefaults.textButtonColors(contentColor = MaterialTheme.colorScheme.error)) {
                        Text("Wyloguj", feedback.fillMaxWidth())
                    }
                }
            }
        }
    }
    if (login) LoginDialog(snapshot.username.orEmpty(), onDismiss = { login = false; onReturnToPlan() }, onLogin = onLogin, accountUi = ui)
    if (logout || retry) LogoutConfirmation(retry,
        onDismiss = { logout = false; retry = false }, onConfirm = {
            val retrying = retry; logout = false; retry = false
            if (retrying) onRetry() else onLogout()
        })
    if (forget) PlanAlertDialog(onDismissRequest = { forget = false }, title = { Text("Usunąć ostrzeżenie?") },
        text = { Text("Usuniemy dane potrzebne do ponowienia. Nie oznacza to potwierdzenia wylogowania z serwera. Następne logowanie utworzy nową sesję", modifier = Modifier.verticalScroll(rememberScrollState())) },
        confirmButton = { TextButton(onClick = { forget = false; onForget() }) { Text("Usuń lokalnie") } },
        dismissButton = { TextButton(onClick = { forget = false }) { Text("Anuluj") } })
    if (empty) PlanAlertDialog(onDismissRequest = { empty = false }, title = { Text("Zastąpić plan pustym?") },
        text = { Text("Ponownie pobierzemy kalendarz. Jeżeli nadal będzie pusty, zastąpi zapisane zajęcia", modifier = Modifier.verticalScroll(rememberScrollState())) },
        confirmButton = { TextButton(onClick = { empty = false; refreshRequested = true; onRefresh(true) }) { Text("Pobierz i zastąp") } },
        dismissButton = { TextButton(onClick = { empty = false }) { Text("Anuluj") } })
}

@Composable
internal fun LoginDialog(initialUsername: String, onDismiss: () -> Unit, onLogin: (String, String, Boolean) -> Unit, initialRemember: Boolean = true, accountUi: AccountUi? = null) {
    // Form fields are never saveable. Optional persistence happens only after successful login, in encrypted storage.
    var submitted by remember { mutableStateOf(false) }
    var observedBusy by remember { mutableStateOf(false) }
    LaunchedEffect(accountUi?.busy, accountUi?.snapshot, submitted) {
        if (submitted && accountUi != null) {
            if (accountUi.busy) observedBusy = true
            else if (observedBusy || !accountUi.snapshot.needsLogin) {
                if (!accountUi.loginFlow && !accountUi.snapshot.needsLogin && accountUi.snapshot.username != null) onDismiss()
                else { submitted = false; observedBusy = false }
            }
        }
    }
    val dismiss = { if (accountUi?.busy != true) onDismiss() }
    androidx.compose.ui.window.Dialog(onDismissRequest = dismiss,
        properties = androidx.compose.ui.window.DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        WithPlanDensity { WelcomeTheme {
            WelcomeScreen(accountUi ?: AccountUi(busy = false, message = ""),
                AccountActions(login = { username, password, remember ->
                    submitted = true; observedBusy = false; onLogin(username, password, remember)
                }, refresh = {}, logout = {}, retryLogout = {}, forgetWarning = {}, load = {}), initialUsername = initialUsername, initialRemember = initialRemember, onDismiss = dismiss)
        } }
    }
}

/** Copy shared with Scriptable 3.18.7, including explicit confirmation of a retry. */
@Composable
internal fun LogoutConfirmation(retry: Boolean, onDismiss: () -> Unit, onConfirm: () -> Unit) {
    PlanAlertDialog(onDismissRequest = onDismiss,
        title = { Text(if (retry) "Ponowić wylogowanie?" else "Wylogować?") },
        text = { Text("Usuniemy zapisane dane logowania, ustawienia i pobrany plan") },
        confirmButton = { TextButton(onClick = onConfirm) { Text(if (retry) "Ponów" else "Wyloguj") } },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Anuluj") } })
}
