// Alle Funktionen zum Nachlesen (Einstellungen → Alle Funktionen). Neue Funktion? Hier eintragen, in NEUIGKEITEN.md steht nur, was in der neuesten Version dazukam.
// [Gruppe, [[Funktion, was sie tut und wo man sie findet], …]]
export const FEATURES = [
  ["Hochladen", [
    ["Songs hochladen", "Auf das Plus tippen: am Handy unten in der Mitte, am PC oben links. Es gehen MP3, WAV, FLAC, OGG, Opus, M4A, AAC und AIFF, auch mehrere auf einmal."],
    ["Qualität", "MP3 oder ohne Qualitätsverlust. Einstellungen → Hochladen."],
    ["Eigenes Bild", "Beim Hochladen oder später unter „Angaben bearbeiten“. Ohne Bild bekommt der Song einen eigenen Farbverlauf."],
    ["Tonart und Tempo", "Erkennt iTape beim Hochladen von selbst. Beides steht auf der Songseite und am PC in der Songliste."],
    ["Bounce-Ordner (nur am PC)", "Was du in diesen Ordner exportierst, ist von selbst in iTape, als neue Version oder als neuer Song. Einstellungen → Bounce-Ordner."],
  ]],
  ["Finden", [
    ["Suche für alles", "Findet Songs, Zeilen im Songtext, Playlists und Kommentare, auch mit kleinen Tippfehlern. Am Handy unten auf „Suchen“ tippen, am PC geht auch Strg + K."],
    ["Schnell erledigen", "In der Suche auch „Playlist“, „Papierkorb“ oder „dunkel“ eingeben und mit Enter bestätigen."],
  ]],
  ["Anhören", [
    ["Zufall und Wiederholen", "Im großen Player. Den öffnest du mit einem Tipp auf die Leiste unten."],
    ["Als Nächstes spielen", "Im Menü (drei Punkte) jedes Songs. Die Warteschlange steht im großen Player unter „Als Nächstes“."],
    ["Lautstärke", "Am PC im großen Player unten rechts und in der Leiste. Ein Klick auf den Lautsprecher schaltet stumm."],
    ["A-B-Schleife", "Wiederholt eine Stelle immer wieder: im großen Player erst A, dann B setzen. Am Handy über die drei Punkte."],
    ["Tempo", "Langsamer oder schneller hören, die Tonhöhe bleibt gleich. Im großen Player, am Handy über die drei Punkte."],
    ["Schlaf-Timer", "Hält die Musik nach einer bestimmten Zeit oder nach dem Song an. Im großen Player, am Handy über die drei Punkte."],
    ["Gleiche Lautstärke und Übergänge", "Einstellungen → Wiedergabe. Auf iPhone und iPad lässt Apple das nicht zu."],
    ["Offline hören", "Lieblingssongs werden von selbst auf dem Gerät gespeichert, ganze Playlists über das Menü der Playlist."],
    ["Zuletzt gehört", "Auf der Startseite neben „Weiterhören“."],
  ]],
  ["Songs und Versionen", [
    ["Stand", "Wie weit ein Song ist: Idee, Demo, Mix, Master oder Fertig. In der Songliste am PC in die Spalte „Stand“ klicken, am Handy über die drei Punkte, oder auf der Songseite. Nur du siehst ihn."],
    ["Alle Songs", "Oben nach Stand auswählen. Am PC stehen Tonart, Tempo und Datum daneben, ein Klick auf die Spalte sortiert. Am Handy sortierst du neben dem Suchfeld."],
    ["Neue Version hochladen", "Auf der Songseite im Reiter „Versionen“. Alte Versionen bleiben erhalten und lassen sich in der Songliste aufklappen."],
    ["Versionen vergleichen", "Auf der Songseite. Beim Umschalten läuft der Song an derselben Stelle weiter."],
    ["Zusammenfassen und abtrennen", "Mehrere Songs werden zu Versionen eines Songs (Menü des Songs), eine Version wird wieder ein eigener Song (Menü der Version)."],
    ["Abschnitte", "Intro, Hook und andere Stellen markieren und direkt anspringen. Im Menü (drei Punkte) des Songs."],
    ["Lieblingssongs", "Mit dem Herz auf der Songseite oder im großen Player. Alle zusammen stehen bei den Playlists auf der Startseite, am PC auch im Menü links."],
    ["Papierkorb", "Gelöschte Songs lassen sich 30 Tage lang wiederherstellen. Einstellungen → Speicher und Sicherung."],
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
    ["Link senden", "Über das Teilen-Symbol auf der Songseite oder „Senden“ im Menü des Songs. Wer den Link hat, hört ohne Konto zu und kann kommentieren."],
    ["Link, Passwort und Download", "Im Menü des Songs oder der Playlist: Link ausschalten, Passwort festlegen, Download erlauben, QR-Code zeigen oder erst ab einem Termin freigeben."],
    ["Ausschnitt teilen", "Nur einen Teil des Songs verschicken. Im selben Fenster."],
    ["Abstimmen lassen", "Andere entscheiden, welche von zwei Versionen besser ist. Im selben Fenster, sobald ein Song mehrere Versionen hat."],
  ]],
  ["Party", [
    ["Party starten", "Am PC im Menü links, am Handy über das Plus, oder im großen Player. Was gerade läuft, läuft für alle weiter. Beim ersten Mal gibst du deinen Namen ein."],
    ["Einladen", "Mit Link oder QR-Code. Deine Gäste brauchen kein Konto und keine App."],
    ["Gemeinsam hören", "Alles geht wie sonst auch: Song antippen, überspringen, Pause. Es gilt dann für alle, und alle hören dieselbe Stelle."],
    ["Warteschlange", "Jeder fügt Songs über das Menü eines Songs hinzu, aus Discover oder aus seiner Bibliothek. Sie kommen vor dem Rest der laufenden Liste dran."],
    ["Wer steuern darf", "Alle. Als Gastgeber kannst du das abschalten, dann können Gäste nur noch Songs hinzufügen."],
    ["Ton auf einem Gerät", "Läuft die Musik schon über einen Lautsprecher, schalte den Ton auf deinem Handy aus. Klingt ein Gerät versetzt, hilft „Klingt es versetzt?“."],
  ]],
  ["Rückmeldungen", [
    ["Kommentare", "Hängen an einer Stelle im Song und erscheinen dort beim Abspielen. Die Buchstaben auf der Welle zeigen, wer etwas geschrieben hat. Ein Tipp darauf springt hin."],
    ["Aufgaben", "Alle Wünsche aus den Kommentaren zum Abhaken. Unter „Rückmeldungen“."],
    ["Lob", "Kommentare wie „Hook ist super“ zählen nicht als Aufgabe. Hat sich iTape vertan, tippe beim Kommentar auf „Aufgabe“ oder „Lob“."],
    ["Zuhörer", "Wer welchen Song wie oft gehört hat. Unter „Rückmeldungen“."],
    ["Hörkurve", "An welcher Stelle Hörer abspringen und was sie mehrmals hören. Unter „Rückmeldungen“, auf der Songseite unter „Hörer“ oder im großen Player."],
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
    ["Sicherung", "Alle Songs mit Bildern, Texten und Kommentaren als ZIP-Datei. Einstellungen → Speicher und Sicherung."],
    ["Hell und dunkel", "Einstellungen → Aussehen."],
  ]],
];
