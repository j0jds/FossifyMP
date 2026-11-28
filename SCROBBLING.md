# Scrobbles + aba Estatísticas (MineFM embutido)

-   **Scrobble automático** (`playback/ScrobbleTracker.kt`): regra do Last.fm — faixa > 30 s, tocada por 50% ou 4 min
    (o que vier primeiro), contando só tempo realmente tocado. `date` = instante em que a faixa começou.
    Liga/desliga em Configurações → "Registrar músicas tocadas".
-   **JSON** (`helpers/ScrobbleStore.kt`): `filesDir/scrobbles.json`, mesmo schema do export do lastfmstats lido pelo MineFM:
    `{ "username", "scrobbles": [ { "track", "artist", "album", "albumId", "date" (epoch ms) } ] }`.
    Importar mescla (sem duplicar `artista+faixa+data`); Exportar gera `lastfmstats-<usuario>.json`, que o MineFM abre direto.
-   **Aba Estatísticas** (`fragments/StatsFragment.kt`): a interface do MineFM (`assets/stats/`) rodando num WebView 100% offline;
    o `/api/scrobbles` do Flask virou uma resposta interceptada que serve o JSON local. Nenhuma permissão nova.
-   Para o MineFM no PC: copie o arquivo exportado para a pasta dele.
-   Fontes (Inter/Space Grotesk/Silkscreen) não são mais baixadas; usa fontes do sistema. Para embutir, ponha `.woff2` em
    `assets/stats/static/fonts/` e declare `@font-face` no `styles.css`.
