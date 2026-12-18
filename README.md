<a name="start"></a>

# <img src="assets/readme/pjatk-inline.png" width="54" height="54" alt=""> PJATK Plan - Twój plan zajęć

Jakie zajęcia masz dzisiaj w planie studiów, o której i w jakiej sali. A ile jeszcze zostało do przerwy policzymy za Ciebie.

Nieoficjalna, darmowa aplikacja studencka na Androida i iPhone’a.

**[Przejdź do pobierania](#pobieranie)**

## Dlaczego to powstało

Jak wygląda (wizualnie) plan zajęć studenta Szanownej Akademii (coś tam komputerowej) każdy student wie, natomiast nie każdy student to akceptuje. Zwłaszcza w dobie dobrodziejstw technologicznych, pozwalających na stworzenie prostej aplikacji w czasie dwóch wykładów i kilku wieczorów (dosłownie). Zrobiłem tę aplikację dla siebie, a skoro już to się stało, to pomyślałem, że takich hejterów jak ja jest więcej. A jeżeli jest ich więcej, to może też chcieliby sprawdzać plan zajęć w aplikacji nieco bardziej przystosowanej do dzisiejszego świata.

## Podgląd aplikacji

Zrzuty z wersji demo na iPhone’a. Przesuń galerię w bok, aby zobaczyć kolejne widoki.

<table role="presentation">
<tr><td nowrap>
  <picture><img src="assets/readme/demo/plan-dnia-ciemny.jpg" width="256" alt="Plan dnia w ciemnym motywie z odliczaniem do końca przerwy."></picture>&nbsp;
  <picture><img src="assets/readme/demo/plan-tygodnia.jpg" width="256" alt="Plan tygodnia z godzinami zajęć i wyróżnionym bieżącym dniem."></picture>&nbsp;
  <picture><img src="assets/readme/demo/plan-dnia-sakura.jpg" width="256" alt="Plan dnia w motywie Sakura z wyróżnionymi trwającymi zajęciami."></picture>&nbsp;
  <picture><img src="assets/readme/demo/plan-dnia-zielony.jpg" width="256" alt="Plan dnia w zielonym motywie z zakończonymi i trwającymi zajęciami."></picture>&nbsp;
  <picture><img src="assets/readme/demo/kalendarz-miesieczny.jpg" width="256" alt="Kalendarz miesięczny z oznaczeniem dni, w których są zajęcia."></picture>&nbsp;
  <picture><img src="assets/readme/demo/ustawienia-wygladu.jpg" width="256" alt="Ustawienia przerw, prowadzących, rozmiaru tekstu i motywu aplikacji."></picture>
</td></tr>
</table>

## Pobieranie

| Android | iPhone |
| --- | --- |
| **[Pobierz na Androida][download-android]** | **[Pobierz na iPhone’a][download-iphone]** · [Plik .js][download-js] |
| Android 8 lub nowszy | Wymaga aplikacji Scriptable |
| [Instrukcja na Androida](android/README.md) | [Instrukcja na iPhone’a](scriptable/README.md) |

Wersje testowe Gakko — **Android 1.0.0-gakko.14** i **iPhone 1.0.0-gakko.13**.

## Co możesz zrobić w aplikacji?

1. **Sprawdź dzień lub cały tydzień** Zobacz godziny zajęć i sale. Z kalendarza miesięcznego przejdź prosto do wybranej daty.
2. **Sprawdź, ile zostało do przerwy** Widok dnia wyróżnia trwające i najbliższe zajęcia oraz odlicza czas do ich rozpoczęcia lub zakończenia.
3. **Ustaw widok po swojemu** Zmień motyw i rozmiar tekstu. Zdecyduj, czy na planie mają się pojawiać przerwy i nazwiska prowadzących.
4. **Zajrzyj do planu bez internetu** Aplikacja pokazuje ostatnią zapisaną wersję.
5. **Zapamiętaj hasło** Nie musisz za każdym razem logować się od nowa, aplikacja zrobi to za Ciebie w tle.
6. **Wypróbuj demo** Przykładowy plan możesz obejrzeć bez logowania.

## Dlaczego aplikacji nie ma w oficjalnych sklepach?

To darmowy, nieoficjalny projekt studencki. Publikowanie w Google Play wiąże się z opłatą za konto deweloperskie. Publikowanie w App Store wymaga płatnego programu Apple dla twórców aplikacji, z opłatą co roku. Dlatego udostępniam pliki za darmo, przez GitHuba.

1. **Android.** Aplikację i jej aktualizacje możesz zainstalować z pobranego pliku.
2. **iPhone.** PJATK Plan działa w aplikacji Scriptable, która jest dostępna w App Store.

## Bezpieczeństwo, Twoje dane

Podczas logowania obie wersje wysyłają login i hasło przez HTTPS bezpośrednio do portalu `planzajec.pjwstk.edu.pl` (czyli robią dokładnie to samo, co przeglądarka internetowa przy logowaniu do `https://planzajec.pjwstk.edu.pl/Logowanie.aspx`). Połączenie nie przechodzi przez _**żaden**_ serwer zewnętrzny. Dane studenta nie są nigdzie wysyłane. Zapis hasła jest domyślnie zaznaczony i umożliwia ponowne logowanie po wygaśnięciu sesji. Możesz go wyłączyć w formularzu. Zapisane hasło przechowywane jest tylko i wyłącznie lokalnie na urządzeniu.

1. **Android** przechowuje plan, login i opcjonalnie hasło w zaszyfrowanym pliku. Klucz trzyma w Android Keystore.
2. **iPhone** przechowuje login i opcjonalnie hasło w Keychain Scriptable. Zapisany plan zajęć trzyma w lokalnych plikach, bez dodatkowego szyfrowania.

Wylogowanie usuwa zapisane konto i plan.

Tworząc aplikacje zrobiłem wszystko, co tylko mogłem i potrafiłem, aby zapewnić bezpieczeństwo danych użytkowników.

Czy te aplikacje są w 100% bezpieczne? Nie. Nic w Internecie nie jest w 100% bezpieczne, a jeżeli ktoś mówi Ci inaczej, to po prostu kłamie. Dlatego też gorąco zachęcam do szukania błędów, luk bezpieczeństwa, analizowania ruchu sieciowego aplikacji i kodu (również narzędziami AI) - a zwłaszcza zapraszam do zgłaszania, jeżeli coś znajdziecie. Formularz kontaktowy jest na samym dole strony.

## Pytania

<details>
<summary>Czemu instalacja na iPhonie jest taka skomplikowana?</summary>

PJATK Plan działa w aplikacji Scriptable, więc przy pierwszym uruchomieniu trzeba przekazać pobrany skrypt do tej aplikacji. Brzmi strasznie, ale to naprawdę tylko **5 kroków**. [Instrukcja ze zrzutami i filmami](scriptable/README.md) dokładnie pokazuje, gdzie stuknąć.

Ale czemu w ogóle trzeba tak kombinować? Bo zamknięty ekosystem Apple nie pozwala na łatwe tworzenie **darmowych** aplikacji.

</details>

<details>
<summary>Czy mogę obejrzeć plan bez logowania?</summary>

Na ekranie powitalnym wybierz **Zobacz wersję demo**. Zobaczysz przykładowy plan dnia i tygodnia.

</details>

<details>
<summary>Czy mój plan działa bez internetu?</summary>

Tak, jeżeli wcześniej logowałeś się i plan został pobrany, to zobaczysz ostatnio zapisany plan.

</details>

<details>
<summary>Jak często aplikacja pobiera plan?</summary>

Po zalogowaniu aplikacja przy otwarciu sprawdza, czy ma już plan z dzisiaj. Na Androidzie robi to też po powrocie do aplikacji. Jeśli planu z dziś jeszcze nie ma, próbuje go pobrać. Po udanym pobraniu korzysta z zapisu do końca dnia. Ikona odświeżania w nagłówku pozwala pobrać plan ręcznie, najwcześniej 2 minuty po ostatnim udanym pobraniu.

</details>

<details>
<summary>Czemu aplikacja automatycznie odświeża plan tylko raz dziennie?</summary>

Plan rzadko zmienia się w ciągu dnia, więc po udanym pobraniu aplikacja korzysta z zapisanej wersji do końca dnia. To ogranicza liczbę zapytań do serwerów uczelni. Jeśli wiesz o zmianie sali albo odwołanych zajęciach, możesz odświeżyć plan ręcznie.

</details>

<details>
<summary>Gdzie znajdę najnowszą wersję aplikacji?</summary>

Wróć do [sekcji Pobieranie](#pobieranie). Zainstaluj aplikację zgodnie z instrukcją dla [Androida](android/README.md) lub [iPhone’a](scriptable/README.md).

</details>

<details>
<summary>W czym są napisane obie wersje?</summary>

Wersja na Androida jest napisana w Kotlinie, a jej interfejs korzysta z Jetpack Compose. Na iPhonie działa JavaScript uruchamiany w Scriptable, a widok planu korzysta z HTML i CSS.

</details>

## Uwagi i zgłoszenia

Masz pomysł lub widzisz błąd? [Wyślij zgłoszenie](https://tally.so/r/NqV69N). E-mail jest opcjonalny. Podaj go, jeśli chcesz dostać odpowiedź.

Autor **SB · s17314**

[download-android]: https://github.com/s17314-pja/pjatk-plan/releases/download/gakko-preview-1/pjatk-android-1.0.0-gakko.14.apk
[download-iphone]: https://github.com/s17314-pja/pjatk-plan/releases/download/gakko-preview-1/PJATK.scriptable
[download-js]: https://github.com/s17314-pja/pjatk-plan/releases/download/gakko-preview-1/PJATK.js
