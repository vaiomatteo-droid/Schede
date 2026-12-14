# Tavoletta propriocettiva aumentata

Pagina web che trasforma una tavoletta propriocettiva normale (wobble 360° o basculante) in una tavoletta "smart": il telefono, fissato sulla tavoletta, fa da sensore e manda l'inclinazione al tablet davanti al cliente.

- **Schermo (tablet)**: giochi (Bersaglio, Stelle, Sciatore, Insegui, Mattoni), test di equilibrio statici (bi/monopodalici, occhi aperti/chiusi) e dinamico a 8 direzioni, storico per cliente con confronti, destro vs sinistro, stampa/PDF, CSV e backup.
- **Sensore (telefono)**: si collega inquadrando il QR sul tablet.
- **Solo telefono, audio**: senza tablet, feedback sonoro (anche a occhi chiusi).

Telefono e tablet si collegano via WebRTC (PeerJS): serve internet su entrambi, oppure il tablet collegato all'hotspot del telefono. I dati delle prove restano nel browser del tablet (IndexedDB): scarica un backup ogni tanto.

Misure ricavate dall'inclinazione della tavoletta: strumento non validato, utile per confrontare la stessa persona nel tempo con la stessa tavoletta e lo stesso protocollo.
