package pl.pjatk.plan.demo

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** Same copy and hierarchy as Scriptable; the caller owns navigation. */
@Composable
internal fun AboutContent() {
    val p = LocalPlanPalette.current
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("PJATK", Modifier.semantics { heading() }, fontSize = 29.sp, fontWeight = FontWeight.Bold)
        Text("Twój plan zajęć", fontSize = 14.sp, color = p.secondary)
        Text("Nieoficjalna aplikacja do przeglądania planu zajęć PJATK, rozwijana jako niezależny projekt studencki.",
            fontSize = 15.sp, lineHeight = 23.sp)
        HorizontalDivider(color = p.actionBorder)
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Text("Autor", fontSize = 14.sp, color = p.secondary)
            Text("SB s17314", fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
        }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Text("Wersja", fontSize = 14.sp, color = p.secondary)
            Text(BuildConfig.VERSION_NAME, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
        }
        HorizontalDivider(color = p.actionBorder)
        Text("Projekt nie jest oficjalnym produktem uczelni ani nie jest przez nią utrzymywany.",
            fontSize = 13.sp, lineHeight = 20.sp, color = p.secondary)
        Text("Informacje o zajęciach pochodzą z uczelnianego serwisu planu. W razie rozbieżności sprawdź plan w serwisie uczelni.",
            fontSize = 13.sp, lineHeight = 20.sp, color = p.secondary)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun AboutSheet(returnToSettings: Boolean = false, onClose: () -> Unit) {
    val p = LocalPlanPalette.current
    ModalBottomSheet(onDismissRequest = onClose, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        sheetMaxWidth = 540.dp, dragHandle = null,
        shape = RoundedCornerShape(topStart = 22.dp, topEnd = 22.dp), containerColor = p.surface) {
        WithPlanDensity { Column(Modifier.fillMaxWidth().heightIn(max = androidx.compose.ui.platform.LocalConfiguration.current.screenHeightDp.dp * .88f)) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 22.dp, vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("O aplikacji", Modifier.weight(1f).semantics { heading() }, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
                if (!returnToSettings) {
                    Surface(onClick = onClose, color = androidx.compose.ui.graphics.Color(0xFFD5243B),
                        contentColor = androidx.compose.ui.graphics.Color.White, shape = CircleShape) {
                        Text("Gotowe", Modifier.padding(horizontal = 12.dp, vertical = 7.dp), fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                    }
                }
            }
            Column(Modifier.weight(1f, fill = false).verticalScroll(rememberScrollState())
                .padding(horizontal = 22.dp).padding(bottom = if (returnToSettings) 8.dp else 24.dp)) {
                AboutContent()
            }
            if (returnToSettings) {
                Button(onClick = onClose, Modifier.fillMaxWidth().padding(horizontal = 22.dp)
                    .padding(top = 8.dp, bottom = 24.dp).heightIn(min = 48.dp),
                    shape = RoundedCornerShape(12.dp),
                    colors = ButtonDefaults.buttonColors(containerColor = p.primary, contentColor = p.primaryInk)) {
                    Text("Wróć do ustawień", fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
                }
            }
        } }
    }
}
