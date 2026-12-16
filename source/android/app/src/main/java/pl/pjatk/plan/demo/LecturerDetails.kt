package pl.pjatk.plan.demo

import org.json.JSONArray
import org.json.JSONObject
import org.jsoup.Jsoup
import java.net.URLDecoder
import java.time.Instant
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.concurrent.CancellationException

internal data class DeltaRecord(val type: String, val id: String, val value: String)

/** ASP.NET lengths count UTF-16 code units, including pipes and supplementary characters. */
internal fun readDelta(text: String): List<DeltaRecord> {
    var position = 0
    val records = mutableListOf<DeltaRecord>()
    fun token(): String {
        val end = text.indexOf('|', position)
        if (end < position) throw PlanException("Niepoprawna odpowiedź szczegółów zajęć.")
        return text.substring(position, end).also { position = end + 1 }
    }
    while (position < text.length) {
        val length = token().toIntOrNull() ?: throw PlanException("Niepoprawna długość odpowiedzi AJAX.")
        val type = token(); val id = token()
        if (length < 0 || length > text.length - position - 1 || records.size >= 2048)
            throw PlanException("Niepełna odpowiedź AJAX.")
        val value = text.substring(position, position + length)
        position += length
        if (text[position++] != '|') throw PlanException("Niepoprawna odpowiedź AJAX.")
        records.add(DeltaRecord(type, id, value))
    }
    if (records.any { it.type == "error" }) throw PlanException("Portal odrzucił szczegóły zajęć.")
    return records
}

data class LecturerResult(val sessionExpired: Boolean = false)

/** Port of the Scriptable Telerik protocol. No scripts or imported markup are executed. */
internal object LecturerProtocol {
    private const val STUDENT = "ctl00\$ContentPlaceHolder1\$DedykowanyPlanStudenta\$"
    private const val SCHEDULER = STUDENT + "PlanZajecRadScheduler"
    private const val TOOLTIP_PANEL = STUDENT + "RadToolTipManager1RTMPanel"
    private const val NAV_PANEL = "ctl00\$ContentPlaceHolder1\$" + STUDENT + "AjaxPanel1Panel"
    private val schedulerId = SCHEDULER.replace('$', '_')
    private val tooltipId = TOOLTIP_PANEL.replace('$', '_')
    private val tooltipState = STUDENT.replace('$', '_') + "RadToolTipManager1_ClientState"
    private val appointmentId = Regex("([0-9]+)@plan\\.pjwstk\\.edu\\.pl")
    private val dateFormat = DateTimeFormatter.ofPattern("dd.MM.uuuu").withZone(Warsaw)
    private val timeFormat = DateTimeFormatter.ofPattern("HH:mm:ss").withZone(Warsaw)
    private val defaults by lazy {
        LecturerProtocol::class.java.getResourceAsStream("/telerik/client-states.json")
            ?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }
            ?: throw PlanException("Brak konfiguracji szczegółów zajęć.")
    }
    internal data class Form(val fields: MutableList<Pair<String, String>>, var target: String?)
    private fun field(fields: List<Pair<String, String>>, key: String) = fields.lastOrNull { it.first == key }?.second
    private fun set(fields: MutableList<Pair<String, String>>, key: String, value: String) = PjatkClient.setField(fields, key, value)
    private fun target(doc: org.jsoup.nodes.Document): String? {
        doc.getElementById(schedulerId + "_3_0")?.let { return it.id() }
        val expected = Regex(Regex.escape(schedulerId) + "_[0-9]+_[0-9]+")
        return doc.select("[id^=$schedulerId]").firstOrNull { expected.matches(it.id()) }?.id()
    }
    internal fun prepare(html: String): Form {
        val doc = Jsoup.parse(html)
        val fields = PjatkClient.formFields(doc, false).toMutableList()
        if (field(fields, "__VIEWSTATE").isNullOrBlank() || field(fields, "__EVENTVALIDATION").isNullOrBlank())
            throw PlanException("Brak aktualnego formularza szczegółów zajęć.")
        if (field(fields, "RadScriptManager1_TSM").isNullOrBlank()) {
            val values = doc.select("script[src]").mapNotNull { script ->
                val source = script.attr("src")
                if (!Regex("[?&]_TSM_HiddenField_=RadScriptManager1_TSM(?:&|$)", RegexOption.IGNORE_CASE).containsMatchIn(source)) null
                else Regex("[?&]_TSM_CombinedScripts_=([^&#]*)", RegexOption.IGNORE_CASE).find(source)?.groupValues?.get(1)?.let {
                    try { URLDecoder.decode(it, "UTF-8").takeIf(String::isNotBlank) } catch (_: Exception) { null }
                }
            }.distinct()
            if (values.size == 1) set(fields, "RadScriptManager1_TSM", values.single())
        }
        val states = JSONObject(defaults)
        for (key in states.keys()) {
            if (field(fields, key) != "") continue // only existing, uninitialized browser-state inputs
            val state = states.getJSONObject(key)
            if (key.endsWith("_dateInput_ClientState")) {
                val name = key.removeSuffix("_dateInput_ClientState").replace('_', '$')
                val iso = field(fields, name) ?: continue
                val display = field(fields, "$name\$dateInput") ?: continue
                if (!Regex("[0-9]{4}-[0-9]{2}-[0-9]{2}").matches(iso) || display.isBlank()) continue
                LocalDate.parse(iso)
                state.put("validationText", "$iso-00-00-00").put("valueAsString", "$iso-00-00-00")
                    .put("lastSetTextBoxValue", display)
            }
            if (key.endsWith("SelectedWeekRadComboBox_ClientState")) {
                val name = key.removeSuffix("_ClientState").replace('_', '$')
                // Match the reference control label; never guess an unrelated semester selection.
                if (field(fields, name) != state.getString("text")) continue
            }
            set(fields, key, state.toString())
        }
        return Form(fields, target(doc))
    }
    private fun week(day: LocalDate) = day.minusDays((day.dayOfWeek.value - 1).toLong())
    internal fun formWeek(form: Form): LocalDate {
        val raw = field(form.fields, schedulerId + "_SelectedDateCalendar_SD")
            ?: throw PlanException("Brak daty kalendarza szczegółów.")
        val date = JSONArray(raw).getJSONArray(0)
        require(date.length() == 3)
        return week(LocalDate.of(date.getInt(0), date.getInt(1), date.getInt(2)))
    }
    internal fun navigationFields(form: Form, direction: Int): List<Pair<String, String>> {
        val fields = form.fields.toMutableList()
        set(fields, "ctl00\$RadScriptManager1", "$NAV_PANEL|$SCHEDULER")
        set(fields, "__EVENTTARGET", SCHEDULER)
        set(fields, "__EVENTARGUMENT", JSONObject().put("Command",
            if (direction > 0) "NavigateToNextPeriod" else "NavigateToPreviousPeriod").toString())
        set(fields, "__ASYNCPOST", "true"); set(fields, tooltipState, "")
        fields.removeAll { it.first == "RadAJAXControlID" }
        fields.add("RadAJAXControlID" to "ctl00_ContentPlaceHolder1_RadAjaxManager1")
        fields.add("RadAJAXControlID" to "ctl00_ContentPlaceHolder1_DedykowanyPlanStudenta_AjaxPanel1")
        return fields
    }
    private fun checkedRecords(text: String): List<DeltaRecord> = readDelta(text).also { records ->
        if (records.any { it.type == "pageRedirect" }) throw PlanException("Portal przekierował pobieranie szczegółów.")
    }
    private fun hiddenFields(form: Form, records: List<DeltaRecord>) {
        records.filter { it.type == "hiddenField" }.forEach { set(form.fields, it.id, it.value) }
    }
    internal fun applyNavigation(form: Form, text: String): LocalDate {
        val records = checkedRecords(text)
        val panel = records.singleOrNull { it.type == "updatePanel" && it.id == NAV_PANEL.replace('$', '_') }
            ?: throw PlanException("Brak panelu nawigacji szczegółów.")
        for (key in listOf("__VIEWSTATE", "__EVENTVALIDATION"))
            if (records.none { it.type == "hiddenField" && it.id == key && it.value.isNotEmpty() })
                throw PlanException("Niepełny stan formularza po zmianie tygodnia.")
        hiddenFields(form, records)
        val doc = Jsoup.parse("<form>${panel.value}</form>")
        val inputs = PjatkClient.formFields(doc, false)
        for (suffix in listOf("_SD", "_AD")) {
            val key = schedulerId + "_SelectedDateCalendar" + suffix
            set(form.fields, key, field(inputs, key) ?: throw PlanException("Brak daty po zmianie tygodnia."))
        }
        form.target = target(doc)
        return formWeek(form)
    }
    internal fun detailFields(form: Form, event: CalendarEvent): List<Pair<String, String>> {
        val id = appointmentId.matchEntire(event.id)?.groupValues?.get(1)
            ?: throw PlanException("Portal nie udostępnia szczegółów tego wydarzenia.")
        val control = form.target ?: throw PlanException("Brak kontrolki zajęć w wybranym tygodniu.")
        val fields = form.fields.toMutableList()
        set(fields, "ctl00\$RadScriptManager1", "$TOOLTIP_PANEL|$TOOLTIP_PANEL")
        set(fields, "__EVENTTARGET", TOOLTIP_PANEL); set(fields, "__EVENTARGUMENT", "undefined")
        set(fields, "__ASYNCPOST", "true")
        set(fields, tooltipState, JSONObject().put("AjaxTargetControl", control).put("Value", id).toString())
        fields.removeAll { it.first == "RadAJAXControlID" }
        return fields
    }
    internal fun parseDetails(form: Form, text: String, event: CalendarEvent): String {
        val records = checkedRecords(text)
        val panel = records.singleOrNull { it.type == "updatePanel" && it.id == tooltipId }
            ?: throw PlanException("Brak panelu szczegółów zajęć.")
        val doc = Jsoup.parse(panel.value)
        fun label(suffix: String): String = doc.select("span[id$=_$suffix]").singleOrNull()?.text()
            ?.replace(Regex("[\\s\\u00A0]+"), " ")?.trim()
            ?: throw PlanException("Niepełne szczegóły zajęć.")
        fun normal(value: String) = value.trim().lowercase(java.util.Locale.ROOT).replace(Regex("[\\s\\u00A0]+"), " ")
        if (label("KodPrzedmiotuLabel") != event.subjectCode || label("DataZajecLabel") != dateFormat.format(event.start) ||
            label("GodzRozpLabel") != timeFormat.format(event.start) || label("GodzZakonLabel") != timeFormat.format(event.end) ||
            normal(label("TypZajecLabel")) != normal(event.type) || normal(label("SalaLabel")) != normal(event.room))
            throw PlanException("Szczegóły nie odpowiadają pobranym zajęciom.")
        val lecturer = label("DydaktycyLabel")
        require(lecturer.length <= 8192)
        hiddenFields(form, records)
        return lecturer
    }

    fun enrich(events: List<CalendarEvent>, pendingCodes: Set<String>, initialPlanHtml: String?,
        getPlan: () -> String, post: (List<Pair<String, String>>) -> String, checkActive: () -> Unit,
        priorityDay: () -> LocalDate? = { null }, nanoTime: () -> Long = System::nanoTime,
        onVerified: (String, String) -> Unit): LecturerResult {
        val weeks = sortedMapOf<LocalDate, MutableMap<String, MutableList<CalendarEvent>>>()
        val weeksByCode = mutableMapOf<String, MutableSet<LocalDate>>()
        for (event in events) {
            val code = event.subjectCode
            if (code !in pendingCodes || !isSubjectCode(code) || !appointmentId.matches(event.id)) continue
            val period = week(event.start.atZone(Warsaw).toLocalDate())
            weeks.getOrPut(period) { linkedMapOf() }.getOrPut(code) { mutableListOf() }.add(event)
            weeksByCode.getOrPut(code) { mutableSetOf() }.add(period)
        }
        if (weeks.isEmpty()) return LecturerResult()

        val deadline = nanoTime() + 600_000_000_000L
        fun checkBudget() {
            checkActive()
            if (nanoTime() >= deadline) throw BudgetReached()
        }
        fun freshForm(): Pair<Form, LocalDate>? = try {
            checkBudget()
            val html = getPlan()
            checkBudget()
            val form = prepare(html)
            form to formWeek(form)
        } catch (e: CancellationException) { throw e }
        catch (e: SessionExpired) { throw e }
        catch (e: BudgetReached) { throw e }
        catch (e: PortalPaused) { throw e }
        catch (_: Exception) { null }

        val warmForm = initialPlanHtml?.let { html ->
            try {
                val form = prepare(html)
                val period = formWeek(form)
                if (form.target != null && period in weeks) form to period else null
            } catch (_: Exception) { null }
        }
        fun removeCode(code: String) {
            for (period in weeksByCode.getValue(code)) {
                val codes = weeks[period] ?: continue
                codes.remove(code)
                if (codes.isEmpty()) weeks.remove(period)
            }
        }

        var requests = 0
        var navigations = 0
        var fallback = false
        try {
            var (form, currentWeek) = warmForm ?: freshForm() ?: return LecturerResult()
            var reusingForm = warmForm != null
            var consecutiveErrors = 0
            while (weeks.isNotEmpty()) {
                checkBudget()
                val selected = priorityDay()
                val preferred = selected?.let(::week)
                val target = if (currentWeek in weeks) currentWeek else weeks.keys.minWith(
                    compareBy<LocalDate>(
                        { kotlin.math.abs(it.toEpochDay() - currentWeek.toEpochDay()) },
                        { it != preferred },
                    ))
                if (target != currentWeek) {
                    if (navigations >= 1040) break
                    val direction = if (currentWeek < target) 1 else -1
                    val next = try {
                        navigations++
                        val response = post(navigationFields(form, direction))
                        checkBudget()
                        applyNavigation(form, response)
                    } catch (e: CancellationException) { throw e }
                    catch (e: SessionExpired) { throw e }
                    catch (e: BudgetReached) { throw e }
                    catch (e: PortalPaused) { throw e }
                    catch (_: Exception) { break }
                    if (direction > 0 && (next <= currentWeek || next > target) ||
                        direction < 0 && (next >= currentWeek || next < target)) break
                    currentWeek = next
                    continue
                }
                if (form.target == null) {
                    weeks.remove(currentWeek)
                    continue
                }
                val candidates = weeks.getValue(currentWeek)
                fun onSelectedDay(event: CalendarEvent) = event.start.atZone(Warsaw).toLocalDate() == selected
                val options = candidates.values.firstOrNull { it.any(::onSelectedDay) } ?: candidates.values.first()
                val event = options.firstOrNull(::onSelectedDay) ?: options.first()
                var received = false
                val name = try {
                    val fields = detailFields(form, event)
                    requests++
                    val response = post(fields)
                    received = true
                    checkBudget()
                    parseDetails(form, response, event)
                } catch (e: CancellationException) { throw e }
                catch (e: BudgetReached) { throw e }
                catch (e: PortalPaused) { throw e }
                catch (e: Exception) {
                    checkBudget()
                    val rejected = received || e is SessionExpired || e is PortalHttpFailure && e.status != 429
                    if (reusingForm && rejected) {
                        reusingForm = false
                        fallback = true
                        val fresh = freshForm() ?: break
                        form = fresh.first
                        currentWeek = fresh.second
                        continue
                    }
                    if (e is SessionExpired) throw e
                    removeCode(event.subjectCode)
                    if (++consecutiveErrors >= 2) break
                    continue
                }
                reusingForm = false
                consecutiveErrors = 0
                removeCode(event.subjectCode)
                // Empty or invalid details leave the code pending and preserve the cached name.
                // Keep disk errors outside the HTTP catch so no request is repeated after a failed write.
                if (name.isNotBlank()) onVerified(event.subjectCode, name)
            }
            checkActive()
            return LecturerResult()
        } catch (_: BudgetReached) {
            return LecturerResult()
        } catch (_: SessionExpired) {
            checkActive()
            return LecturerResult(sessionExpired = true)
        } finally {
            if (requests > 0 || navigations > 0 || fallback)
                java.util.logging.Logger.getLogger("PJATK.Lecturers")
                    .info("Szczegóły: $requests, zmiany tygodnia: $navigations, awaryjne pobranie formularza: $fallback")
        }
    }

    private class BudgetReached : Exception()
}
