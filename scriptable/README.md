# PJATK Plan na iPhonie

Plan działa w aplikacji **Scriptable**.

1. [Przejdź do filmu z dodania skryptu PJATK Plan do aplikacji Scriptable (19 s)](#film-z-dodania-do-scriptable)
2. [Przejdź do filmu z dodania skrótu PJATK Plan do ekranu głównego - krok opcjonalny (43 s)](#film-z-dodania-skrótu)

## Dodanie do Scriptable

1. Zainstaluj [Scriptable][scriptable-app] z App Store i otwórz aplikację.
2. Na [stronie pobierania](../README.md#pobieranie) wybierz **Pobierz na iPhone’a**. Jeśli przeglądarka poprosi o potwierdzenie, stuknij **Pobierz**.
3. Otwórz pobrany plik jedną z dwóch ścieżek.

   1. **Z aplikacji Pliki.** W **Ostatnich** lub **Pobranych** znajdź `PJATK.scriptable`. Przytrzymaj plik, stuknij **Udostępnij** i wybierz **Scriptable**.
   2. **Z przeglądarki.** Otwórz listę pobrań w przeglądarce, w której pobrałeś plik. Odszukaj `PJATK.scriptable`, otwórz jego menu udostępniania i stuknij **Scriptable**.

   Jeśli **Scriptable** nie ma w rzędzie aplikacji, przewiń go i sprawdź opcję **Więcej**.

   <img src="../assets/readme/iphone/pliki-udostepnij.jpg" width="260" alt="Menu pliku w aplikacji Pliki. Zaznaczono Udostępnij w górnym rzędzie.">
   <img src="../assets/readme/iphone/przegladarka-scriptable.jpg" width="260" alt="Menu udostępniania pobranego pliku PJATK.scriptable. Zaznaczono Scriptable w rzędzie aplikacji.">

4. Stuknij **Add to My Scripts**. Jeśli po imporcie otworzy się edytor, zamknij go przyciskiem **×**, żeby wrócić do listy skryptów.

   <img src="../assets/readme/iphone/scriptable-dodaj-skrypt.jpg" width="260" alt="Podgląd importu skryptu PJATK. Na dole zaznaczono przycisk Add to My Scripts.">

5. Aby otworzyć **PJATK Plan**, stuknij skrypt **PJATK** na liście w **Scriptable**. Na ekranie powitalnym możesz zalogować się danymi do portalu planu uczelni albo wybrać **Zobacz wersję demo**.

Jeśli import pliku się nie uda, skorzystaj z [opcji awaryjnej](#awaryjne-wklejenie-kodu).

**Pasek Scriptable nad planem**

Po otwarciu planu zobaczysz u góry przyciski **X** i **Udostępnij**. Ten pasek wyświetla Scriptable, więc PJATK Plan nie może zmienić ani ukryć tych przycisków.

<img src="../assets/readme/iphone/scriptable-pasek.jpg" width="260" alt="PJATK Plan w trybie demo. Niebieska ramka obejmuje pasek Scriptable z X po lewej i ikoną Udostępnij po prawej.">

### Dodanie skrótu na ekranie głównym - krok opcjonalny, poprawia wygodę korzystania

Po instalacji możesz dodać skrót do PJATK Plan obok innych aplikacji. Jeśli aplikacji Skróty nie ma na iPhonie, [pobierz ją z App Store][shortcuts-app].

1. W aplikacji **Skróty** stuknij **+**, wyszukaj i dodaj czynność **URL**.
2. Wklej poniższy adres. Po `scriptable:` są dokładnie **trzy ukośniki**.

   ```text
   scriptable:///run/PJATK
   ```

3. Pod spodem dodaj systemową czynność **Otwórz adresy URL** z niebieską strzałką. Użyje adresu z pierwszej czynności.

   <img src="../assets/readme/iphone/skroty-wybierz-url.jpg" width="260" alt="Wyszukiwanie czynności w aplikacji Skróty. Zaznaczono wynik URL.">
   <img src="../assets/readme/iphone/skroty-otworz-adres.jpg" width="260" alt="Edytor Skrótów z adresem scriptable:///run/PJATK oraz podłączoną czynnością Otwórz URL.">

4. Stuknij strzałkę przy nazwie skrótu u góry. Wybierz **Zmień nazwę** i wpisz **PJATK Plan**. Następnie ponownie stuknij strzałkę i wybierz **Do ekranu głównego**.

   <img src="../assets/readme/iphone/skroty-do-ekranu-glownego.jpg" width="260" alt="Menu pod nazwą skrótu z opcją Zmień nazwę u góry i zaznaczoną opcją Do ekranu głównego na dole.">

   **Opcjonalnie — własna ikona.** Jeśli chcesz użyć logo PJATK Plan, [pobierz ikonę PJATK Plan (PNG)][shortcut-icon]. W podglądzie skrótu stuknij **Obrazek → Wybierz plik** i wskaż pobrany `PJATK-icon.png`. Jeśli wybierasz domyślną ikonę, przejdź do kroku 5.

   <img src="../assets/readme/iphone/skroty-wybierz-ikone.jpg" width="260" alt="Podgląd ikony ekranu głównego w trybie Obrazek. Zaznaczono Wybierz plik.">

5. W podglądzie stuknij **Dodaj**. Na ekranie głównym stuknij nową ikonę, żeby otworzyć plan.

   <img src="../assets/readme/iphone/gotowa-ikona.jpg" width="260" alt="Ekran główny iPhone’a z zaznaczoną ikoną czerwonego kalendarza podpisaną PJATK Plan.">

Jeśli pojawi się komunikat **Cannot Open URL**, sprawdź trzy ukośniki po `scriptable:` i nazwę **PJATK** na liście skryptów.

## Aktualizacja

Pobierz nowszy `PJATK.scriptable` ze [strony pobierania](../README.md#pobieranie) i ponownie wybierz **Udostępnij → Scriptable**. Jeśli Scriptable zapyta o zastąpienie istniejącego skryptu **PJATK**, wybierz zastąpienie. Gdy import nie daje takiej możliwości, zaktualizuj istniejący skrypt przez [wklejenie kodu](#awaryjne-wklejenie-kodu). Dzięki zachowaniu nazwy **PJATK** skrót nadal otworzy plan.

## Awaryjne wklejenie kodu

1. Pobierz [plik `PJATK.js`][script-source] i otwórz go w aplikacji Pliki. Zaznacz całą treść i skopiuj ją.
2. **Przy pierwszej instalacji** w Scriptable stuknij **+**, wklej kod i nazwij skrypt **PJATK**.
3. **Przy aktualizacji** otwórz edytor istniejącego skryptu **PJATK**, zaznacz cały stary kod i wklej nowy. Zachowaj nazwę **PJATK**.
4. Zamknij edytor i uruchom skrypt **PJATK** z listy.

## Film z dodania do Scriptable

Film pokazuje pobranie pliku, dodanie skryptu do Scriptable i pierwsze uruchomienie w trybie demo (19 s).

https://github.com/user-attachments/assets/6c823d51-878b-4ba2-92b3-01679cc6c313

## Film z dodania skrótu

Film pokazuje utworzenie skrótu, wybór ikony i otwarcie planu demo z ekranu głównego (43 s).

https://github.com/user-attachments/assets/ced641ec-cfb6-466c-ab20-156f428fed99

[scriptable-app]: https://apps.apple.com/pl/app/scriptable/id1405459188
[shortcuts-app]: https://apps.apple.com/pl/app/shortcuts/id915249334
[script-source]: https://github.com/s17314-pja/pjatk-plan/releases/download/scriptable-v1.0.0-rc.4/PJATK.js
[shortcut-icon]: https://github.com/s17314-pja/pjatk-plan/releases/download/scriptable-v1.0.0-rc.4/PJATK-icon.png
