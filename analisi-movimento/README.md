# Analisi del movimento

App web per analizzare da video (o dal vivo con la fotocamera) squat, sit-to-stand, affondo e corsa su tapis roulant: angoli articolari, ripetizioni, asimmetrie destra/sinistra rispetto a riferimenti di massima, e confronto della stessa persona nel tempo.

- Il riconoscimento della postura (MediaPipe Pose) gira interamente nel telefono: i video non vengono caricati da nessuna parte.
- Clienti e sessioni restano nel browser del dispositivo (IndexedDB). Scarica regolarmente un backup dalla pagina Riferimenti.
- Installabile nella schermata Home e utilizzabile senza rete.

Stima 2D da una sola telecamera: errore di alcuni gradi. Strumento di osservazione e confronto, non di diagnosi.
