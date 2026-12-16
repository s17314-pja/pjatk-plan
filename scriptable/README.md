# PJATK na iPhonie

Plan działa w aplikacji **Scriptable**.

## Instalacja

1. Zainstaluj **Scriptable** z App Store i otwórz aplikację po raz pierwszy.
2. Na [stronie pobierania](../README.md#pobieranie) wybierz **Pobierz PJATK.scriptable**. Jeśli Safari poprosi o potwierdzenie, stuknij **Pobierz**.
3. W aplikacji **Pliki** znajdź pobrany `PJATK.scriptable`. Przytrzymaj plik, stuknij **Udostępnij**, wybierz **Scriptable** i potwierdź import. Jeśli Scriptable nie widać w menu udostępniania, sprawdź listę aplikacji pod **Więcej**.
4. W Scriptable stuknij **PJATK** na liście skryptów. Zaloguj się danymi do portalu planu uczelni lub wybierz **Zobacz wersję demo**.

Jeśli import pliku się nie uda, skorzystaj z [opcji awaryjnej](#awaryjne-wklejenie-kodu).

## Aktualizacja

Pobierz nowszy `PJATK.scriptable` ze [strony pobierania](../README.md#pobieranie) i ponownie wybierz **Udostępnij → Scriptable**. Jeśli Scriptable zapyta o zastąpienie istniejącego skryptu **PJATK**, wybierz zastąpienie. Gdy import nie daje takiej możliwości, zaktualizuj istniejący skrypt przez [wklejenie kodu](#awaryjne-wklejenie-kodu). Dzięki zachowaniu nazwy **PJATK** skrót nadal otworzy plan.

## Awaryjne wklejenie kodu

1. Otwórz [treść `PJATK.js` na GitHubie][script-source] i stuknij ikonę dwóch kartek (**Copy raw content**). Jeśli jej nie widzisz, stuknij **Raw**, zaznacz całą treść i ją skopiuj.
2. **Przy pierwszej instalacji** w Scriptable stuknij **+**, wklej kod i nazwij skrypt **PJATK**.
3. **Przy aktualizacji** otwórz edytor istniejącego skryptu **PJATK**, zaznacz cały stary kod i wklej nowy. Zachowaj nazwę **PJATK**.
4. Zamknij edytor i uruchom **PJATK** z listy skryptów.

## Skrót na ekranie początkowym

Po instalacji możesz dodać ikonę PJATK obok innych aplikacji.

**[Pobierz ikonę PJATK (PNG)](https://github.com/s17314-pja/pjatk-plan/releases/download/scriptable-v1.0.0-rc.2/PJATK-icon.png)**

1. W aplikacji **Skróty** stuknij **+** i dodaj czynność **Adres URL**.
2. Wklej poniższy adres. Po `scriptable:` są dokładnie **trzy ukośniki**.

   ```text
   scriptable:///run?scriptName=PJATK
   ```

3. Dodaj czynność **Otwórz adresy URL**, która użyje adresu z poprzedniego kroku. Nazwij skrót **PJATK** i uruchom go przyciskiem **▶**.
4. Gdy plan się otworzy, w menu skrótu wybierz **Dodaj do ekranu początkowego**.
5. Stuknij ikonę w podglądzie, wybierz **Wybierz plik** i wskaż pobrany `PJATK-icon.png`. Stuknij **Dodaj**.

Jeśli pojawi się komunikat **Cannot Open URL**, sprawdź liczbę ukośników po `scriptable:` i upewnij się, że skrypt na liście w Scriptable nazywa się **PJATK**.

[script-source]: https://github.com/s17314-pja/scriptable-scripts/blob/pjatk-v1.0.0-rc.2/pjatk/PJATK.js
