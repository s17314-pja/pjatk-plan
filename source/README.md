# Źródła PJATK Plan 1.0.0-rc.3

Ta kopia odpowiada instalatorom z [wydania 1.0.0-rc.3](https://github.com/s17314-pja/pjatk-plan/releases/tag/scriptable-v1.0.0-rc.3).

1. [Android](android/) zawiera kod aplikacji, zasoby oraz konfigurację Gradle z commita `61e921cb7a85bc9a5f03fd9f6fd6a4d27bdae5fd`. Wersja aplikacji to **1.0.0-rc.3**, a kod wersji Androida to **35**. Plik APK z wydania ma SHA-256 `eb514fa48f3473b35c27175acb906bba4ac9a7d3bb695f9ec3a202781b0a94db`.
2. [Scriptable](scriptable/PJATK.js) zawiera `PJATK.js` z commita `a1647c39a38836da6770c83f4c684a2cfa1c247f`. Treść jest bajt w bajt zgodna z polem `script` w `PJATK.scriptable` z wydania. SHA-256 pliku JS to `8ec4e9820e9e6e413048d6c1fd0b748b9f36f941501d80bf8a5c65b222da115a`.

## Kod Androida

Projekt otworzysz w Android Studio z katalogu `source/android`. Do kompilacji potrzebne są JDK 17 oraz Android SDK i Build Tools 36. W wydaniu wykorzystano wariant `assembleBeta`. Podpis lokalnie zbudowanego pliku zależy od klucza użytego przy kompilacji.

Kopia obejmuje kod i zasoby aplikacji z `app/src/main`, konfigurację kompilacji oraz Gradle Wrapper. Zasób Telerik zachowuje domyślne wartości kontrolek portalu planu. Wewnętrzny dokument pochodzenia tego zasobu, wariant diagnostyczny, materiały testowe i konfiguracja podpisu z repozytorium roboczego są poza zakresem tej kopii.
