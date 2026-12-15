# <img src="assets/readme/pjatk-inline.png" width="36" height="36" alt=""> PJATK — Twój plan zajęć

Co masz dzisiaj, o której i w jakiej sali. A do przerwy odliczymy za Ciebie.

Nieoficjalna, darmowa aplikacja studencka na Androida i iPhone’a.

## Pobieranie

**Podgląd prywatny.** Pobranie wymaga zalogowania na GitHubie i dostępu do repozytorium danej platformy.

| Android | iPhone |
| :--- | :--- |
| **[Pobierz APK][download-android]** | **[Pobierz PJATK.js][download-iphone]** |
| 0.13.4 beta · Android 8 lub nowszy | 3.19.10 · wymaga Scriptable |
| [Instalacja i aktualizacja](#android) | [Instalacja i aktualizacja](#iphone) |

## Instalacja

### Android

1. Pobierz [APK][download-android] i otwórz go na telefonie.
2. Jeśli pojawi się pytanie o zgodę, zezwól na instalowanie z używanego źródła, np. przeglądarki lub aplikacji Pliki. Wróć do instalatora i stuknij **Zainstaluj**. [Pomoc Androida][android-help].
3. Otwórz **PJATK** i zaloguj się danymi do portalu planu uczelni. Jeśli chcesz tylko obejrzeć aplikację, stuknij **Zobacz wersję demo**.

**Aktualizacja.** Pobierz nowszy APK i otwórz go, gdy obecna wersja jest nadal zainstalowana. Wybierz **Aktualizuj**, aby zachować zapisany plan i ustawienia. Jeśli instalator zgłosi konflikt, zachowaj obecną aplikację, żeby nie stracić danych.

### iPhone

1. Zainstaluj i otwórz [Scriptable z App Store][scriptable-app].
2. Pobierz [PJATK.js][download-iphone]. W aplikacji **Pliki** przenieś go do folderu **iCloud Drive → Scriptable**. Jeśli folderu nie widać, sprawdź, czy masz włączony iCloud Drive i dostęp Scriptable do iCloud.
3. Uruchom **PJATK** w Scriptable i zaloguj się danymi do portalu planu uczelni. Możesz też wybrać **Zobacz wersję demo** bez logowania.

**Aktualizacja.** Przenieś nowy `PJATK.js` do tego samego folderu i wybierz **Zastąp**. Zachowaj dokładną nazwę pliku, żeby skrót nadal otwierał plan.

<details>
<summary>Dodaj ikonę PJATK do ekranu początkowego</summary>

1. W aplikacji **Skróty** stuknij **+**. Dodaj czynność **Adres URL** i wpisz `scriptable:///run/PJATK`.
2. Dodaj czynność **Otwórz adresy URL**. Nazwij skrót **PJATK**.
3. W menu skrótu wybierz **Dodaj do ekranu początkowego**. Jeśli chcesz użyć [ikony PJATK](assets/readme/pjatk-inline.png), zapisz ją w Plikach i wybierz ją po stuknięciu ikony podglądu. Stuknij **Dodaj**.

[Instrukcja Apple][apple-shortcuts] · [Adresy URL Scriptable][scriptable-url]

</details>

## Dlaczego to powstało

Chciałem szybko sprawdzić plan na telefonie, więc zrobiłem własny. Możesz zajrzeć do planu dnia lub całego tygodnia, sprawdzić salę, zobaczyć, ile zostało do przerwy, i zmienić wygląd.

Prowadzę ten darmowy projekt studencki bez publikacji w sklepach. Na Androidzie udostępniam plik APK do bezpośredniej instalacji. Na iPhonie PJATK działa jako skrypt w Scriptable, które pobierzesz z App Store.

## Twoje dane

Podczas logowania obie wersje wysyłają login i hasło przez HTTPS bezpośrednio do portalu `planzajec.pjwstk.edu.pl`. Połączenie nie przechodzi przez serwer autora. Zapis hasła jest domyślnie zaznaczony i umożliwia ponowne logowanie po wygaśnięciu sesji. Możesz go wyłączyć w formularzu.

1. **Android** przechowuje konto, sesję, plan i opcjonalnie hasło w zaszyfrowanym pliku. Klucz trzyma w Android Keystore.
2. **iPhone** przechowuje login i opcjonalnie hasło w Keychain Scriptable. Zapisany plan trzyma w lokalnych plikach bez dodatkowego szyfrowania przez skrypt.

Wylogowanie usuwa zapisane konto i plan. Do zakończenia sesji w portalu potrzebne jest połączenie z internetem. Jeśli ta część się nie powiedzie, aplikacja pokaże opcję dokończenia wylogowania.

## Pytania

<details>
<summary>Czy mogę obejrzeć plan bez logowania?</summary>

Na ekranie powitalnym wybierz **Zobacz wersję demo**. Zobaczysz przykładowy plan dnia i tygodnia.

</details>

<details>
<summary>Jak zalogować się po raz pierwszy?</summary>

Otwórz PJATK i wpisz dane do portalu planu w formularzu powitalnym. Jeśli logowanie się nie udaje, sprawdź te same dane na [stronie planu PJATK][portal].

</details>

<details>
<summary>Czy mój plan działa bez internetu?</summary>

Tak, po pierwszym udanym pobraniu zobaczysz ostatnio zapisany plan. Żeby pobrać zmiany z uczelni, użyj odświeżania w nagłówku planu po powrocie do internetu.

</details>

<details>
<summary>Gdzie znajdę aktualizację?</summary>

Wróć do [sekcji Pobieranie](#pobieranie), porównaj numer wersji i pobierz plik dla swojego telefonu. Zainstaluj go zgodnie z instrukcją aktualizacji dla [Androida](#android) lub [iPhone’a](#iphone).

</details>

<details>
<summary>W czym są napisane obie wersje?</summary>

Wersja na Androida jest napisana w Kotlinie, a jej interfejs korzysta z Jetpack Compose. Na iPhonie działa JavaScript uruchamiany w Scriptable, a widok planu korzysta z HTML i CSS.

</details>

## Uwagi i zgłoszenia

Masz pomysł lub widzisz błąd? Opisz, co się stało, podaj platformę i wersję aplikacji. Jeśli znasz sposób, by poprawić działanie planu, napisz, komu zmiana pomoże.

Szczegóły luki bezpieczeństwa przekaż autorowi prywatnie. W zgłoszeniu pomiń hasła, pliki sesji i dane z prywatnego planu.

Autor **SB · s17314**

[download-android]: https://github.com/s17314-pja/pjatk-android/releases/download/v0.13.4-beta/pjatk-android-0.13.4-beta.apk
[download-iphone]: https://github.com/s17314-pja/scriptable-scripts/releases/download/pjatk-v3.19.10/PJATK.js
[android-help]: https://support.google.com/pixelphone/answer/7391672?hl=pl
[scriptable-app]: https://apps.apple.com/pl/app/scriptable/id1405459188
[apple-shortcuts]: https://support.apple.com/pl-pl/guide/shortcuts/apd735880972/ios
[scriptable-url]: https://scriptable.app/docs/reference/urlscheme/
[portal]: https://planzajec.pjwstk.edu.pl/logowanie.aspx
