# <img src="assets/readme/pjatk-inline.png" width="36" height="36" alt=""> PJATK — Twój plan zajęć

Co masz dzisiaj, o której i w jakiej sali. A do przerwy odliczymy za Ciebie.

Nieoficjalna, darmowa aplikacja studencka na Androida i iPhone’a.

## Podgląd aplikacji

Widoki demo w wersji na iPhone’a. Na wąskim ekranie przesuń galerię w bok.

<table role="presentation">
<tr>
  <td><a href="assets/readme/demo/plan-dnia-ciemny.jpg"><img src="assets/readme/demo/plan-dnia-ciemny.jpg" width="120" alt="Plan dnia w ciemnym motywie z odliczaniem do końca przerwy."></a></td>
  <td><a href="assets/readme/demo/plan-tygodnia.jpg"><img src="assets/readme/demo/plan-tygodnia.jpg" width="120" alt="Plan tygodnia z godzinami zajęć i wyróżnionym bieżącym dniem."></a></td>
  <td><a href="assets/readme/demo/plan-dnia-sakura.jpg"><img src="assets/readme/demo/plan-dnia-sakura.jpg" width="120" alt="Plan dnia w motywie Sakura z wyróżnionymi trwającymi zajęciami."></a></td>
  <td><a href="assets/readme/demo/plan-dnia-zielony.jpg"><img src="assets/readme/demo/plan-dnia-zielony.jpg" width="120" alt="Plan dnia w zielonym motywie z zakończonymi i trwającymi zajęciami."></a></td>
  <td><a href="assets/readme/demo/kalendarz-miesieczny.jpg"><img src="assets/readme/demo/kalendarz-miesieczny.jpg" width="120" alt="Kalendarz miesięczny z oznaczeniem dni, w których są zajęcia."></a></td>
  <td><a href="assets/readme/demo/ustawienia-wygladu.jpg"><img src="assets/readme/demo/ustawienia-wygladu.jpg" width="120" alt="Ustawienia przerw, prowadzących, rozmiaru tekstu i motywu aplikacji."></a></td>
</tr>
</table>

## Pobieranie

**Podgląd prywatny.** Pobranie wymaga zalogowania na GitHubie. Do APK potrzebujesz też dostępu do prywatnego repozytorium Androida.

| Android | iPhone |
| :--- | :--- |
| **[Pobierz APK][download-android]** | **[Pobierz PJATK.scriptable][download-iphone]** |
| 1.0.0-rc.3 · Android 8 lub nowszy | 1.0.0-rc.3 · wymaga Scriptable |
| [Instrukcja na Androida](android/README.md) | [Instrukcja na iPhone’a](scriptable/README.md) |

## Dlaczego to powstało

Chciałem szybko sprawdzić plan na telefonie, więc zrobiłem własny. Możesz zajrzeć do planu dnia lub całego tygodnia, sprawdzić salę, zobaczyć, ile zostało do przerwy, i zmienić wygląd.

## Dlaczego aplikacji nie ma w oficjalnych sklepach?

To darmowy, nieoficjalny projekt studencki. Na razie udostępniam go przez GitHuba, żeby ograniczyć koszty i czas poświęcony na publikowanie wydań w sklepach.

1. **Android.** APK można zainstalować bezpośrednio z pobranego pliku. Aktualizacje udostępniam w ten sam sposób.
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
<summary>Jak zalogować się po raz pierwszy?</summary>

Otwórz PJATK i wpisz dane do portalu planu w formularzu powitalnym. Jeśli logowanie się nie udaje, sprawdź te same dane na stronie planu zajęć PJATK.

</details>

<details>
<summary>Czy mój plan działa bez internetu?</summary>

Tak, po pierwszym udanym pobraniu zobaczysz ostatnio zapisany plan. Żeby pobrać zmiany z uczelni, użyj odświeżania w nagłówku planu po powrocie do internetu.

</details>

<details>
<summary>Gdzie znajdę aktualizację?</summary>

Wróć do [sekcji Pobieranie](#pobieranie), porównaj numer wersji i pobierz plik dla swojego telefonu. Zainstaluj go zgodnie z instrukcją aktualizacji dla [Androida](android/README.md#aktualizacja) lub [iPhone’a](scriptable/README.md#aktualizacja).

</details>

<details>
<summary>W czym są napisane obie wersje?</summary>

Wersja na Androida jest napisana w Kotlinie, a jej interfejs korzysta z Jetpack Compose. Na iPhonie działa JavaScript uruchamiany w Scriptable, a widok planu korzysta z HTML i CSS.

</details>

## Uwagi i zgłoszenia

Masz pomysł lub widzisz błąd? [Dodaj zgłoszenie na GitHubie](https://github.com/s17314-pja/pjatk-plan/issues/new). W prywatnym podglądzie potrzebujesz konta z dostępem do repozytorium. Przy błędzie podaj platformę, wersję aplikacji i kroki, po których wystąpił. Przy pomyśle opisz, co warto zmienić i komu to pomoże.

Jeśli podejrzewasz lukę bezpieczeństwa, poproś w zgłoszeniu o prywatny kontakt. Szczegóły luki przekaż prywatnie. W zgłoszeniach pomiń hasła, pliki sesji i dane z prywatnego planu.

Autor **SB · s17314**

[download-android]: https://github.com/s17314-pja/pjatk-android/releases/download/v1.0.0-rc.3/pjatk-android-1.0.0-rc.3.apk
[download-iphone]: https://github.com/s17314-pja/pjatk-plan/releases/download/scriptable-v1.0.0-rc.3/PJATK.scriptable
