// Alle Funktionen zum Nachlesen (Einstellungen → Alle Funktionen). Neue Funktion? Hier eintragen, in NEUIGKEITEN.md steht nur, was in der neuesten Version dazukam.
// [Gruppe, [[Funktion, was sie tut und wo man sie findet], …]]
export const FEATURES = [
  ["Hochladen", [
    ["Songs hochladen", "Oben auf das Plus tippen. Es gehen MP3, WAV, FLAC, OGG, Opus, M4A, AAC und AIFF, auch mehrere auf einmal."],
    ["Qualität", "MP3 oder ohne Qualitätsverlust. Einstellungen → Klang."],
    ["Eigenes Bild", "Beim Hochladen oder später unter „Angaben bearbeiten“. Ohne Bild bekommt der Song einen eigenen Farbverlauf."],
    ["Tonart und Tempo", "Erkennt iTape beim Hochladen von selbst. Beides steht auf der Songseite."],
    ["Bounce-Ordner (nur am PC)", "Was du in diesen Ordner exportierst, ist von selbst in iTape, als neue Version oder als neuer Song. Einstellungen → Bounce-Ordner."],
  ]],
  ["Anhören", [
    ["Zufall und Wiederholen", "Im großen Player. Den öffnest du mit einem Tipp auf die Leiste unten."],
    ["Als Nächstes spielen", "Im Menü (drei Punkte) jedes Songs. Die Warteschlange steht im großen Player."],
    ["A-B-Schleife", "Wiederholt eine Stelle immer wieder: im großen Player erst A, dann B setzen."],
    ["Tempo", "Langsamer oder schneller hören, die Tonhöhe bleibt gleich. Im großen Player."],
    ["Schlaf-Timer", "Hält die Musik nach einer bestimmten Zeit oder nach dem Song an. Im großen Player."],
    ["Gleiche Lautstärke und Übergänge", "Einstellungen → Wiedergabe. Auf iPhone und iPad lässt Apple das nicht zu."],
    ["Offline hören", "Lieblingssongs werden von selbst auf dem Gerät gespeichert, ganze Playlists über das Menü der Playlist."],
    ["Zuletzt gehört", "Im Menü oben links."],
  ]],
  ["Songs und Versionen", [
    ["Neue Version hochladen", "Auf der Songseite unter „Versionen“. Alte Versionen bleiben erhalten und lassen sich in der Songliste aufklappen."],
    ["Versionen vergleichen", "Auf der Songseite. Beim Umschalten läuft der Song an derselben Stelle weiter."],
    ["Zusammenfassen und abtrennen", "Mehrere Songs werden zu Versionen eines Songs (Menü des Songs), eine Version wird wieder ein eigener Song (Menü der Version)."],
    ["Abschnitte", "Intro, Hook und andere Stellen markieren und direkt anspringen. Auf der Songseite."],
    ["Lieblingssongs", "Mit dem Herz auf der Songseite. Alle zusammen stehen im Menü oben links."],
    ["Papierkorb", "Gelöschte Songs lassen sich 30 Tage lang wiederherstellen. Im Menü oben links."],
  ]],
  ["Songtext", [
    ["Songtext hinzufügen", "Auf der Songseite oder im Menü des Songs."],
    ["Mitlaufender Songtext", "„Mit dem Song synchronisieren“ wählen und beim Hören bei jeder Zeile tippen. Der Text läuft dann im großen Player mit."],
    ["Songtext bearbeiten", "Zeilen verschieben, ab einer Zeile neu tippen oder den Text ändern."],
  ]],
  ["Playlists und Projekte", [
    ["Zu Playlist hinzufügen", "Als Knopf auf der Songseite, in Discover und im großen Player. Das geht auch mit Songs von anderen."],
    ["Gemeinsame Playlist", "Im Menü der Playlist „Freunde einladen“. Alle können dann Songs hinzufügen."],
    ["Album, EP oder Projekt", "Im Menü der Playlist, mit Release-Datum."],
  ]],
  ["Teilen", [
    ["Link senden", "Über das Teilen-Symbol. Wer den Link hat, hört ohne Konto zu und kann kommentieren."],
    ["Link, Passwort und Download", "Im Menü des Songs oder der Playlist: Link ausschalten, Passwort festlegen, Download erlauben, QR-Code zeigen oder erst ab einem Termin freigeben."],
    ["Ausschnitt teilen", "Nur einen Teil des Songs verschicken. Im selben Fenster."],
    ["Abstimmen lassen", "Andere entscheiden, welche von zwei Versionen besser ist. Im selben Fenster, sobald ein Song mehrere Versionen hat."],
  ]],
  ["Party", [
    ["Party erstellen", "Im Menü oben links unter „Party“ . Beim ersten Mal gibst du deinen Namen ein, danach startet sie direkt. Im Menü einer Playlist startet sie gleich mit deren Songs. Den Namen änderst du in den Einstellungen unter Konto."],
    ["Einladen", "Mit Link oder QR-Code. Deine Gäste brauchen kein Konto und keine App."],
    ["Gleichzeitig hören", "Alle Geräte spielen dieselbe Stelle. Klingt eines versetzt, etwa über Bluetooth, hilft „Klingt es versetzt?“."],
    ["Warteschlange", "Jeder kann Songs hinzufügen: aus Discover oder eigene aus dem Konto. Wünsche kommen vor den Songs einer mitgebrachten Playlist dran."],
    ["Ton aus", "Läuft die Musik schon über einen Lautsprecher, schalte in der Party den Ton auf deinem Handy aus. Songs hinzufügen geht trotzdem."],
  ]],
  ["Rückmeldungen", [
    ["Kommentare", "Hängen an einer Stelle im Song und erscheinen dort beim Abspielen."],
    ["Aufgaben", "Alle offenen Kommentare auf einen Blick, zum Abhaken. Im Menü oben links."],
    ["Zuhörer", "Wer welchen Song wie oft gehört hat. Im Menü oben links."],
    ["Hörkurve", "An welcher Stelle Hörer abspringen und was sie mehrmals hören. Im Menü oben links oder im großen Player."],
    ["Mitteilungen", "Wenn jemand deinen Song hört, dazu ein Wochenrückblick am Montag. Einstellungen → Mitteilungen."],
  ]],
  ["Discover", [
    ["Songs veröffentlichen", "Im Menü des Songs. Er steht dann für alle in Discover und auf deinem Profil."],
    ["Entdecken", "Veröffentlichte Songs nach Genre durchsuchen, mit einem Herz merken und Leuten folgen."],
    ["Statistik", "Wie oft deine veröffentlichten Songs gehört wurden."],
  ]],
  ["Mit Pebble (nur am PC)", [
    ["iTape zwischen Spotify", "Pebble spielt zwischen deinen Spotify-Songs Songs aus einer iTape-Playlist. Den Link dazu trägst du in den Pebble-Einstellungen ein."],
    ["Songs aus Pebble steuern", "Spielt Pebble einen iTape-Song, steht er unten in der Leiste. Dort kannst du ihn anhalten oder überspringen."],
    ["Songtext in Pebble", "Läuft in iTape ein Song mit synchronisiertem Text, zeigt Pebble die Zeilen mit an."],
  ]],
  ["Daten und Aussehen", [
    ["Sicherung", "Alle Songs mit Bildern, Texten und Kommentaren als ZIP-Datei. Einstellungen → Sicherung."],
    ["Hell und dunkel", "Einstellungen → Design."],
  ]],
];
