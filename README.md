# <img src="assets/readme/pjatk-inline.png" width="36" height="36" alt=""> PJATK — Twój plan zajęć

Co masz dzisiaj, o której i w jakiej sali. A ile jeszcze do przerwy policzymy za Ciebie.

Nieoficjalna, darmowa aplikacja studencka na Androida i iPhone’a.

## Dlaczego to powstało

Jak wygląda plan szanownej Akademii (coś tam komputerowej) każdy student wie, natomiast nie każdy student to akceptuje. Zwłaszcza w dobie dobrodziejstw technologicznych pozwalających na stworzenie prostej aplikacji na dwóch wykładach i kilku wieczorach (dosłownie). Zrobiłem tę aplikację dla siebie, a skoro już to się stało, to pomyślałem, że takich hejterów jak ja jest więcej. A jeżeli jest ich więcej, to może też chcieliby sprawdzać plan zajęć w aplikacji nieco bardziej przystosowanej do dzisiejszego świata.

## Podgląd aplikacji

Zrzuty z wersji demo na iPhone’a. Przesuń galerię w bok, aby zobaczyć kolejne widoki.

<table role="presentation">
<tr><td nowrap>
  <picture><img src="assets/readme/demo/plan-dnia-ciemny.jpg" width="228" alt="Plan dnia w ciemnym motywie z odliczaniem do końca przerwy."></picture>&nbsp;
  <picture><img src="assets/readme/demo/plan-tygodnia.jpg" width="228" alt="Plan tygodnia z godzinami zajęć i wyróżnionym bieżącym dniem."></picture>&nbsp;
  <picture><img src="assets/readme/demo/plan-dnia-sakura.jpg" width="228" alt="Plan dnia w motywie Sakura z wyróżnionymi trwającymi zajęciami."></picture>&nbsp;
  <picture><img src="assets/readme/demo/plan-dnia-zielony.jpg" width="228" alt="Plan dnia w zielonym motywie z zakończonymi i trwającymi zajęciami."></picture>&nbsp;
  <picture><img src="assets/readme/demo/kalendarz-miesieczny.jpg" width="228" alt="Kalendarz miesięczny z oznaczeniem dni, w których są zajęcia."></picture>&nbsp;
  <picture><img src="assets/readme/demo/ustawienia-wygladu.jpg" width="228" alt="Ustawienia przerw, prowadzących, rozmiaru tekstu i motywu aplikacji."></picture>
</td></tr>
</table>

## Pobieranie

### Android

**[Pobierz na Androida][download-android]** · [Jak zainstalować](android/README.md)

Wersja **1.0.0-rc.3**. Działa na telefonach z Androidem 8 lub nowszym.

### iPhone

**[Pobierz na iPhone’a][download-iphone]** · [Jak zainstalować](scriptable/README.md)

Wersja **1.0.0-rc.3**. Wymaga aplikacji Scriptable.

## Dlaczego aplikacji nie ma w oficjalnych sklepach?

To darmowy, nieoficjalny projekt studencki. Publikowanie w Google Play wiąże się z jednorazową opłatą za konto deweloperskie. Publikowanie w App Store wymaga płatnego programu Apple dla twórców aplikacji, z opłatą co roku. Dlatego na razie udostępniam pliki przez GitHuba.

1. **Android.** Aplikację i jej aktualizacje możesz zainstalować z pobranego pliku.
2. **iPhone.** PJATK działa w Scriptable, które jest dostępne w App Store. Osobna pozycja PJATK w App Store wymagałaby przygotowania i utrzymywania samodzielnej aplikacji.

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
<summary>Czy mój plan działa bez internetu?</summary>

Tak, po pierwszym udanym pobraniu zobaczysz ostatnio zapisany plan. Żeby pobrać zmiany z uczelni, użyj odświeżania w nagłówku planu po powrocie do internetu.

</details>

<details>
<summary>Jak często aplikacja pobiera plan?</summary>

Po zalogowaniu aplikacja przy otwarciu sprawdza, czy ma już plan z dzisiaj według czasu w Polsce. Na Androidzie robi to też po powrocie do aplikacji. Jeśli planu z dziś jeszcze nie ma, próbuje go pobrać. Po udanym pobraniu korzysta z zapisu do końca dnia. Plan możesz też odświeżyć ręcznie ikoną w nagłówku.

</details>

<details>
<summary>Gdzie znajdę najnowszą wersję aplikacji?</summary>

Wróć do [sekcji Pobieranie](#pobieranie), porównaj numer wersji i pobierz plik dla swojego telefonu. Zainstaluj go zgodnie z instrukcją aktualizacji dla [Androida](android/README.md#aktualizacja) lub [iPhone’a](scriptable/README.md#aktualizacja).

</details>

<details>
<summary>W czym są napisane obie wersje?</summary>

Wersja na Androida jest napisana w Kotlinie, a jej interfejs korzysta z Jetpack Compose. Na iPhonie działa JavaScript uruchamiany w Scriptable, a widok planu korzysta z HTML i CSS.

</details>

## Uwagi i zgłoszenia

Masz pomysł lub widzisz błąd? [Wyślij zgłoszenie bez logowania](https://tally.so/r/NqV69N). E-mail jest opcjonalny. Podaj go, jeśli chcesz dostać odpowiedź.

Jeśli podejrzewasz lukę bezpieczeństwa, poproś w formularzu o prywatny kontakt i zostaw e-mail. Szczegóły luki przekaż prywatnie. W zgłoszeniach pomiń hasła, pliki sesji i dane z prywatnego planu.

Autor **SB · s17314**

[download-android]: https://github.com/s17314-pja/pjatk-android/releases/download/v1.0.0-rc.3/pjatk-android-1.0.0-rc.3.apk
[download-iphone]: https://github.com/s17314-pja/pjatk-plan/releases/download/scriptable-v1.0.0-rc.3/PJATK.scriptable
