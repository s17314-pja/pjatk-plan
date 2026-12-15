# PJATK na iPhonie

Plan działa w aplikacji **Scriptable**.

## Instalacja

Zainstaluj **Scriptable** z App Store i otwórz aplikację po raz pierwszy.

### Bez iCloud Drive

1. Otwórz [treść `PJATK.js` na GitHubie][script-source]. Nad kodem stuknij ikonę dwóch kartek (**Copy raw content**). Jeśli jej nie widzisz, stuknij **Raw**, a następnie zaznacz i skopiuj całą treść.
2. W Scriptable stuknij **+** i wklej skopiowany kod do pustego edytora. Jeśli iPhone poprosi o zgodę na wklejenie z przeglądarki, zezwól.
3. Stuknij nazwę skryptu u góry i wpisz **PJATK**. Zamknij edytor, a następnie stuknij **PJATK** na liście skryptów.

### Z iCloud Drive

1. Na [stronie pobierania](../README.md#pobieranie) wybierz **Pobierz PJATK.js**.
2. W aplikacji **Pliki** przenieś pobrany plik do folderu **iCloud Drive → Scriptable**. Jeśli folderu nie widać, sprawdź, czy masz włączony iCloud Drive i dostęp Scriptable do iCloud.
3. Otwórz Scriptable i stuknij **PJATK** na liście skryptów.

Po uruchomieniu zaloguj się danymi do portalu planu uczelni lub wybierz **Zobacz wersję demo**.

## Aktualizacja

1. **Bez iCloud Drive** — skopiuj [treść nowej wersji][script-source]. W Scriptable otwórz edytor istniejącego skryptu **PJATK**, zaznacz cały stary kod i wklej nowy. Zachowaj nazwę **PJATK**.
2. **Z iCloud Drive** — pobierz nowy `PJATK.js` ze [strony pobierania](../README.md#pobieranie). Przenieś go do tego samego folderu i wybierz **Zastąp**. Zachowaj dokładną nazwę `PJATK.js`, żeby skrót nadal otwierał plan.

## Skrót na ekranie początkowym

Po instalacji możesz dodać ikonę PJATK obok innych aplikacji.

1. W aplikacji **Skróty** stuknij **+**. Dodaj czynność **Adres URL** i wpisz `scriptable:///run/PJATK`.
2. Dodaj czynność **Otwórz adresy URL**. Nazwij skrót **PJATK**.
3. W menu skrótu wybierz **Dodaj do ekranu początkowego**. Jeśli chcesz użyć [ikony PJATK](../assets/readme/pjatk-inline.png), zapisz ją w Plikach i wybierz ją po stuknięciu ikony podglądu. Stuknij **Dodaj**.

[script-source]: https://github.com/s17314-pja/scriptable-scripts/blob/pjatk-v3.19.10/pjatk/PJATK.js
