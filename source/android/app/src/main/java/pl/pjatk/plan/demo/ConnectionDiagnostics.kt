package pl.pjatk.plan.demo

import java.io.IOException
import java.io.InterruptedIOException
import java.net.*
import javax.net.ssl.*

internal enum class PortalStage(val label: String) {
    LOGIN_FORM("formularz logowania"), LOGIN_POST("wysłanie logowania"),
    PLAN("strona planu"), EXPORT("przygotowanie eksportu"),
    CALENDAR("pobranie kalendarza"), LOGOUT("wylogowanie"), OTHER("połączenie z portalem")
}
internal class PortalConnectionFailure(stage: PortalStage, error: IOException) :
    PlanException(connectionMessage(stage, error))

internal fun connectionMessage(stage: PortalStage, error: IOException): String {
    val causes = generateSequence(error as Throwable?) { it.cause }.take(12).toList()
    val (code, description) = when {
        causes.any { it is UnknownHostException } -> "DNS" to "Telefon nie może odczytać adresu portalu. Sprawdź dostęp do strony w przeglądarce oraz ustawienia DNS/VPN."
        causes.any { it is SSLHandshakeException || it is SSLPeerUnverifiedException } ->
            "TLS_CERT" to "Nie udało się potwierdzić bezpiecznego połączenia z portalem. Sprawdź datę telefonu i otwieranie strony w przeglądarce."
        causes.any { it is SSLException } -> "TLS" to "Przerwano bezpieczne połączenie z portalem."
        causes.any { it is SocketTimeoutException || it is InterruptedIOException } ->
            "TIMEOUT" to "Przekroczono czas oczekiwania na portal."
        causes.any { it is ConnectException || it is NoRouteToHostException } ->
            "CONNECT" to "Nie można połączyć się z serwerem portalu. Sprawdź sieć lub VPN."
        causes.any { it is ProtocolException } -> "PROTOCOL" to "Serwer przerwał komunikację HTTP."
        else -> "NETWORK_IO" to "Połączenie z portalem zostało przerwane."
    }
    return description + " Etap: " + stage.label + " [" + code + "]. Zapisany plan pozostaje bez zmian."
}

internal fun accountFailureMessage(error: Exception): String = when (error) {
    is PlanException -> error.message.orEmpty()
    is IOException -> "Nie można odczytać lub zapisać danych na telefonie [LOCAL_IO]. Dotychczasowy zapis zachowano."
    else -> "Nie udało się bezpiecznie zapisać danych [LOCAL_STORE]. Dotychczasowy zapis zachowano."
}
