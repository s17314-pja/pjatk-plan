package pl.pjatk.plan.demo

import okhttp3.*
import okhttp3.HttpUrl.Companion.toHttpUrl
import org.jsoup.Jsoup
import java.net.URLDecoder
import java.time.LocalDate
import java.util.concurrent.TimeUnit

open class PlanException(message: String) : Exception(message)
class AuthenticationRejected : PlanException("Logowanie nie powiodło się. Wpisz ponownie login i hasło.")
class SessionExpired : PlanException("Sesja wygasła. Zaloguj się ponownie; zapisany plan pozostaje dostępny.")
class EmptyCalendar : PlanException("Serwer zwrócił pusty plan. Dotychczasowy zapis zachowano.")
data class CalendarDownload(val text: String, val names: Map<String, String>, val planHtml: String? = null)
internal class PortalHttpFailure(val status: Int, message: String) : PlanException(message)

interface PortalSession {
    fun login(username: String, password: String)
    fun checkConnection() { throw PlanException("Diagnostyka połączenia jest niedostępna.") }
    fun download(): CalendarDownload
    fun enrichLecturers(events: List<CalendarEvent>, pendingCodes: Set<String>, initialPlanHtml: String?,
        priorityDay: () -> LocalDate?, onVerified: (String, String) -> Unit): LecturerResult = LecturerResult()
    fun logout()
    fun cookies(): List<String>
    fun cancel()
    fun hasAuthenticatedCookie(): Boolean = false
    fun limitOperationTo(seconds: Long) {}
}

internal class PortalCookies(private val origin: HttpUrl, saved: List<String>) : CookieJar {
    private val values = saved.mapNotNull { Cookie.parse(origin, it) }.toMutableList()
    @Synchronized override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
        if (url.scheme != origin.scheme || url.host != origin.host || url.port != origin.port) return
        cookies.forEach { cookie ->
            values.removeAll { it.name == cookie.name && it.domain == cookie.domain && it.path == cookie.path }
            if (cookie.toString().length > 8192) throw PlanException("Cookie sesji jest zbyt duże.")
            if (cookie.matches(url.newBuilder().encodedPath(cookie.path).build()) && cookie.expiresAt > System.currentTimeMillis() && cookie.value.isNotEmpty())
                values.add(cookie)
        }
        if (values.size > 64) throw PlanException("Zbyt wiele danych sesji.")
    }
    @Synchronized override fun loadForRequest(url: HttpUrl): List<Cookie> {
        values.removeAll { it.expiresAt <= System.currentTimeMillis() }
        if (url.scheme != origin.scheme || url.host != origin.host || url.port != origin.port) return emptyList()
        return values.filter { it.matches(url) }
    }
    @Synchronized fun snapshot(): List<String> {
        values.removeAll { it.expiresAt <= System.currentTimeMillis() }
        return values.map { it.toString() }
    }
    @Synchronized fun authenticated() = loadForRequest(origin.resolve("TwojPlan.aspx")!!).any { it.name == ".ASPXAUTH" && it.value.isNotEmpty() }
}

class PjatkClient internal constructor(
    private val base: HttpUrl = "https://planzajec.pjwstk.edu.pl/".toHttpUrl(),
    savedCookies: List<String> = emptyList(),
    allowLoopbackHttp: Boolean = false,
    private val backoff: PortalBackoff = PortalBackoff(),
) : PortalSession {
    init {
        require(base.isHttps || allowLoopbackHttp && base.host in setOf("localhost", "127.0.0.1"))
        require(base.username.isEmpty() && base.password.isEmpty() && base.encodedPath == "/")
    }
    private val jar = PortalCookies(base, savedCookies)
    // Share sockets, TLS configuration and dispatcher, but NEVER a mutable cookie jar.
    private val http = (if (base.isHttps && base.host == "planzajec.pjwstk.edu.pl")
        productionTransport else otherTransport).newBuilder().cookieJar(jar).build()
    private var verifiedPlan: Page? = null // consumed once by download after successful login
    private var deadlineNanos: Long? = null
    private var operationSeconds = 90L
    @Volatile private var activeCall: Call? = null
    @Volatile private var cancelled = false
    private data class Page(val code: Int, val url: HttpUrl, val headers: Headers, val text: String)
    private fun trusted(url: HttpUrl) = url.scheme == base.scheme && url.host == base.host &&
        url.port == base.port && url.username.isEmpty() && url.password.isEmpty()
    private fun address(path: String) = base.resolve(path) ?: throw PlanException("Niepoprawny adres portalu.")
    private fun isPath(url: HttpUrl, path: String) = trusted(url) && url.encodedPath.equals("/" + path, true)
    private fun loginPage(page: Page) = isPath(page.url, "Logowanie.aspx") ||
        page.text.contains("Login1\$Password")
    private fun planPage(page: Page) = page.code == 200 && isPath(page.url, "TwojPlan.aspx") &&
        page.text.contains("CalendarICalExportButton") && !page.text.contains("Login1\$Password")

    private fun request(path: String, fields: List<Pair<String, String>>? = null, ajax: Boolean = false,
                        redirects: Boolean = true): Page {
        val stage = when (path) {
            "Logowanie.aspx" -> if (fields == null) PortalStage.LOGIN_FORM else PortalStage.LOGIN_POST
            "TwojPlan.aspx" -> if (fields == null) PortalStage.PLAN else PortalStage.EXPORT
            "TwojICal.aspx" -> PortalStage.CALENDAR
            "Wylogowanie.aspx" -> PortalStage.LOGOUT
            else -> PortalStage.OTHER
        }
        var url = address(path)
        var body: RequestBody? = fields?.let { pairs -> FormBody.Builder().apply {
            pairs.forEach { (key, value) -> add(key, value) }
        }.build() }
        repeat(6) { attempt ->
            if (cancelled) throw java.util.concurrent.CancellationException()
            if (!trusted(url)) throw PlanException("Zablokowano przekierowanie poza portal PJATK.")
            backoff.check()
            val builder = Request.Builder().url(url)
                .header("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/158.0.0.0 Safari/537.36 PJATKAndroid/${BuildConfig.VERSION_NAME}")
                .header("Accept-Language", "pl,en;q=0.8")
                .header("Cache-Control", "no-cache")
            if (body != null) builder.post(body!!).header("Origin", base.toString().removeSuffix("/"))
            builder.header("Referer", address(if (path == "Logowanie.aspx") path else "TwojPlan.aspx").toString())
            if (ajax) builder.header("X-MicrosoftAjax", "Delta=true")
                .header("X-Requested-With", "XMLHttpRequest").header("Accept", "*/*")
            val deadline = deadlineNanos ?: (System.nanoTime() + TimeUnit.SECONDS.toNanos(operationSeconds))
                .also { deadlineNanos = it }
            val remaining = deadline - System.nanoTime()
            if (remaining <= 0) throw backoff.pause(reason = connectionMessage(stage, java.net.SocketTimeoutException()))
            val call = http.newCall(builder.build())
            call.timeout().timeout(minOf(remaining, TimeUnit.SECONDS.toNanos(if (operationSeconds == 600L) 15 else 60)), TimeUnit.NANOSECONDS)
            activeCall = call
            if (cancelled) call.cancel()
            val page = try {
                call.execute().use { response ->
                    if (cancelled) throw java.util.concurrent.CancellationException()
                    if (response.code == 429 || response.code == 503)
                        throw backoff.pause(response.header("Retry-After"),
                            "Portal jest chwilowo niedostępny (HTTP ${response.code}; ${stage.label}).")
                    val responseBody = response.body ?: throw PlanException("Pusta odpowiedź portalu.")
                    val source = responseBody.source()
                    source.request(8L * 1024 * 1024 + 1)
                    if (source.buffer.size > 8L * 1024 * 1024) throw PlanException("Odpowiedź portalu jest zbyt duża.")
                    val charset = responseBody.contentType()?.charset(Charsets.UTF_8) ?: Charsets.UTF_8
                    Page(response.code, response.request.url, response.headers, String(source.readByteArray(), charset))
                }
            } catch (error: java.io.IOException) {
                if (cancelled) throw java.util.concurrent.CancellationException()
                if (error is javax.net.ssl.SSLException) throw PortalConnectionFailure(stage, error)
                throw backoff.pause(reason = connectionMessage(stage, error))
            } finally { activeCall = null }
            if (page.code in 500..599)
                throw PortalHttpFailure(page.code, "Portal jest chwilowo niedostępny (HTTP ${page.code}; ${stage.label}). Spróbuj później.")
            if (page.code in setOf(301, 302, 303, 307, 308) && redirects) {
                val next = page.headers["Location"]?.let { url.resolve(it) }
                    ?: throw PlanException("Niepoprawne przekierowanie portalu.")
                if (!trusted(next)) throw PlanException("Zablokowano przekierowanie poza portal PJATK.")
                if (attempt == 5) throw PlanException("Zbyt wiele przekierowań portalu.")
                if (page.code in setOf(301, 302, 303)) body = null
                url = next
            } else return page
        }
        throw PlanException("Nie udało się odczytać odpowiedzi portalu.")
    }

    override fun checkConnection() {
        val page = request("Logowanie.aspx")
        if (page.code != 200) throw PlanException("Formularz logowania: HTTP " + page.code + " [PUBLIC_FORM].")
        if (!page.text.contains("Login1\$Password"))
            throw PlanException("Serwer nie zwrócił oczekiwanego formularza [PUBLIC_FORM].")
    }

    override fun login(username: String, password: String) {
        verifiedPlan = null
        if (username.isBlank() || password.isEmpty()) throw PlanException("Uzupełnij login i hasło.")
        val form = request("Logowanie.aspx")
        if (form.code != 200 || !form.text.contains("Login1\$Password"))
            throw PlanException("Nie można pobrać formularza logowania.")
        val fields = formFields(form.text, true).toMutableList()
        setField(fields, "ctl00\$ContentPlaceHolder1\$Login1\$UserName", username)
        setField(fields, "ctl00\$ContentPlaceHolder1\$Login1\$Password", password)
        setField(fields, "ctl00\$ContentPlaceHolder1\$Login1\$LoginButton", "Zaloguj")
        val response = request("Logowanie.aspx", fields, redirects = false)
        val next = response.headers["Location"]?.let { response.url.resolve(it) }
        if (response.code == 200 && loginPage(response))
            throw AuthenticationRejected()
        if (response.code !in setOf(302, 303) || next == null ||
            !isPath(next, "TwojPlan.aspx") || !jar.authenticated())
            throw PlanException("Portal nie potwierdził oczekiwanego przebiegu logowania. Zapisane dane zachowano.")
        val plan = request("TwojPlan.aspx")
        if (plan.code in setOf(401, 403) || loginPage(plan)) throw SessionExpired()
        if (!planPage(plan)) throw PlanException("Nie można zweryfikować strony planu po logowaniu. Zapisane dane zachowano.")
        verifiedPlan = plan
    }

    override fun download(): CalendarDownload {
        val plan = verifiedPlan?.also { verifiedPlan = null } ?: request("TwojPlan.aspx")
        if (plan.code in setOf(401, 403) || loginPage(plan)) throw SessionExpired()
        if (!planPage(plan)) throw PlanException("Nie można pobrać strony planu.")
        val planDocument = Jsoup.parse(plan.text)
        val fields = formFields(planDocument, false).toMutableList()
        val prefix = "ctl00\$ContentPlaceHolder1\$"
        val button = prefix + "DedykowanyPlanStudenta\$CalendarICalExportButton"
        mapOf("__EVENTTARGET" to "", "__EVENTARGUMENT" to "", "__ASYNCPOST" to "true",
            "RadAJAXControlID" to "ctl00_ContentPlaceHolder1_RadAjaxManager1",
            "ctl00\$RadScriptManager1" to prefix + prefix + "RodzajPlanuMultiPagePanel|" + button,
            button to "Eksportuj do iCalendar").forEach { (key, value) -> setField(fields, key, value) }
        val export = request("TwojPlan.aspx", fields, ajax = true, redirects = false)
        val redirect = export.headers["Location"]?.let { export.url.resolve(it) }
        if (loginPage(export) || redirect != null && isPath(redirect, "Logowanie.aspx")) throw SessionExpired()
        if (export.code != 200) throw PlanException("Nie udało się przygotować eksportu kalendarza.")
        val target = deltaRedirect(export.text)?.let { address(URLDecoder.decode(it, "UTF-8")) }
            ?: throw PlanException("Portal nie potwierdził eksportu kalendarza.")
        if (isPath(target, "Logowanie.aspx")) throw SessionExpired()
        if (!isPath(target, "TwojICal.aspx")) throw PlanException("Niepoprawny adres eksportu kalendarza.")
        val calendar = request("TwojICal.aspx")
        if (loginPage(calendar)) throw SessionExpired()
        if (calendar.code != 200) throw PlanException("Nie można pobrać kalendarza.")
        return CalendarDownload(calendar.text, subjectNames(planDocument), plan.text)
    }

    override fun enrichLecturers(events: List<CalendarEvent>, pendingCodes: Set<String>, initialPlanHtml: String?,
        priorityDay: () -> LocalDate?, onVerified: (String, String) -> Unit): LecturerResult {
        fun checked(page: Page): String {
            if (page.code in setOf(401, 403) || loginPage(page) ||
                page.headers["Location"]?.let { page.url.resolve(it) }?.let { isPath(it, "Logowanie.aspx") } == true)
                throw SessionExpired()
            if (page.code != 200) throw PortalHttpFailure(page.code, "Nie można pobrać szczegółów prowadzących.")
            return page.text
        }
        // A separate background client owns this pass; core export still has its 90-second budget.
        operationSeconds = 600
        deadlineNanos = null
        return LecturerProtocol.enrich(events, pendingCodes, initialPlanHtml,
            getPlan = {
                val page = request("TwojPlan.aspx")
                checked(page)
                if (!planPage(page)) throw PlanException("Nie można pobrać formularza szczegółów.")
                page.text
            },
            post = { fields -> checked(request("TwojPlan.aspx", fields, ajax = true, redirects = false)) },
            checkActive = { if (cancelled) throw java.util.concurrent.CancellationException() },
            priorityDay = priorityDay, onVerified = onVerified)
    }

    override fun logout() {
        val response = request("Wylogowanie.aspx", redirects = false)
        val target = response.headers["Location"]?.let { response.url.resolve(it) }
        if (!(response.code == 200 || response.code in setOf(302, 303) && target != null &&
                    isPath(target, "Logowanie.aspx"))) throw PlanException("Serwer nie potwierdził wylogowania.")
    }
    override fun cookies() = jar.snapshot()
    override fun cancel() { cancelled = true; verifiedPlan = null; activeCall?.cancel() }
    override fun hasAuthenticatedCookie() = jar.authenticated()
    override fun limitOperationTo(seconds: Long) {
        require(seconds > 0)
        operationSeconds = minOf(operationSeconds, seconds)
        val limit = System.nanoTime() + TimeUnit.SECONDS.toNanos(operationSeconds)
        deadlineNanos = deadlineNanos?.let { minOf(it, limit) } ?: limit
    }

    companion object {
        private fun transport(portalTls: Boolean): OkHttpClient = OkHttpClient.Builder().apply {
            if (portalTls) PortalTls.configure(this)
        }.followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
            .addNetworkInterceptor { chain ->
                val response = chain.proceed(chain.request())
                // OkHttp can repeat 503 with Retry-After: 0 before handing it to the caller.
                if (response.code == 503 && response.header("Retry-After")?.toIntOrNull() == 0)
                    response.newBuilder().header("Retry-After", "1").build()
                else response
            }
            .connectTimeout(15, TimeUnit.SECONDS).readTimeout(30, TimeUnit.SECONDS)
            .callTimeout(60, TimeUnit.SECONDS).build()
        private val productionTransport by lazy { transport(true) }
        private val otherTransport by lazy { transport(false) }

        internal fun setField(fields: MutableList<Pair<String, String>>, key: String, value: String) {
            fields.removeAll { it.first == key }; fields.add(key to value)
        }
        internal fun formFields(html: String, hiddenOnly: Boolean): List<Pair<String, String>> = formFields(Jsoup.parse(html), hiddenOnly)
        internal fun formFields(doc: org.jsoup.nodes.Document, hiddenOnly: Boolean): List<Pair<String, String>> {
            val form = doc.selectFirst("form") ?: throw PlanException("Brak formularza ASP.NET.")
            val fields = mutableListOf<Pair<String, String>>()
            form.select("input,select,textarea").forEach { element ->
                val name = element.attr("name")
                if (name.isBlank() || element.hasAttr("disabled") ||
                    element.parents().any { it.tagName() == "fieldset" && it.hasAttr("disabled") }) return@forEach
                val type = element.attr("type").lowercase()
                if (hiddenOnly && (element.tagName() != "input" || type != "hidden")) return@forEach
                when (element.tagName()) {
                    "input" -> {
                        if (type in setOf("submit", "button", "image", "reset", "file")) return@forEach
                        if (type in setOf("checkbox", "radio") && !element.hasAttr("checked")) return@forEach
                        fields.add(name to if (element.hasAttr("value")) element.attr("value")
                            else if (type in setOf("checkbox", "radio")) "on" else "")
                    }
                    "textarea" -> fields.add(name to element.wholeText())
                    "select" -> {
                        val options = element.select("option").filter { !it.hasAttr("disabled") &&
                            !it.parents().any { p -> p.tagName() == "optgroup" && p.hasAttr("disabled") } }
                        val chosen = options.filter { it.hasAttr("selected") }
                        val selected = if (element.hasAttr("multiple")) chosen else
                            listOfNotNull(chosen.lastOrNull() ?: options.firstOrNull())
                        selected.forEach { fields.add(name to if (it.hasAttr("value")) it.attr("value") else it.text()) }
                    }
                }
            }
            return fields
        }
        internal fun deltaRedirect(text: String): String? {
            val redirects = readDelta(text).filter { it.type == "pageRedirect" }
            if (redirects.size > 1) throw PlanException("Wieloznaczna odpowiedź eksportu.")
            return redirects.singleOrNull()?.value
        }
        internal fun subjectNames(html: String): Map<String, String> = subjectNames(Jsoup.parse(html))
        internal fun subjectNames(doc: org.jsoup.nodes.Document): Map<String, String> {
            val names = mutableMapOf<String, String>(); val ambiguous = mutableSetOf<String>()
            doc.select("#ctl00_ContentPlaceHolder1_DedykowanyPlanStudenta_PrzedmiotyStudentaListBox li").forEach {
                val match = Regex("""^([\p{L}\p{N}_.-]+)\s+-\s+(.+)$""").find(it.text()) ?: return@forEach
                val code = match.groupValues[1]
                val name = match.groupValues[2].replace(Regex("""\s*\((wykład|ćwiczenia|laboratorium|seminarium|lektorat|projekt|warsztaty|internet\s*-\s*wykład)\)\s*$""", RegexOption.IGNORE_CASE), "").trim()
                if (code in ambiguous || name.isBlank() || code.length > 256 || name.length > 16384) return@forEach
                if (names.containsKey(code) && names[code] != name) { names.remove(code); ambiguous.add(code) }
                else names[code] = name
            }
            return names
        }
    }
}
