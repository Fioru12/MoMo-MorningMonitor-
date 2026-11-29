// Citazioni locali: il servizio online usato in passato (quotable.io) non è più raggiungibile.
const QUOTES = [
  { content: 'La vita è ciò che accade mentre sei occupato a fare altri piani.', author: 'John Lennon' },
  { content: 'Il modo migliore per predire il futuro è inventarlo.', author: 'Alan Kay' },
  { content: 'Fatti non foste a viver come bruti, ma per seguir virtute e canoscenza.', author: 'Dante Alighieri' },
  { content: 'Chi ha un perché per vivere sopporta quasi ogni come.', author: 'Friedrich Nietzsche' },
  { content: 'La semplicità è la suprema sofisticazione.', author: 'Leonardo da Vinci' },
  { content: 'Non è perché le cose sono difficili che non osiamo, è perché non osiamo che sono difficili.', author: 'Seneca' },
  { content: 'Il segreto per andare avanti è iniziare.', author: 'Mark Twain' },
  { content: 'Fai ogni giorno una cosa che ti spaventa.', author: 'Eleanor Roosevelt' },
  { content: 'La felicità non è qualcosa di già pronto: deriva dalle tue azioni.', author: 'Dalai Lama' },
  { content: 'Siamo ciò che facciamo ripetutamente. L\'eccellenza non è un atto, ma un\'abitudine.', author: 'Will Durant' },
  { content: 'Non contare i giorni, fa\' che i giorni contino.', author: 'Muhammad Ali' },
  { content: 'Il tempo è la cosa più preziosa che un uomo possa spendere.', author: 'Teofrasto' },
  { content: 'Chi si ferma è perduto.', author: 'Proverbio' },
  { content: 'Ogni lungo viaggio inizia con un primo passo.', author: 'Lao Tzu' },
  { content: 'La perfezione si ottiene non quando non c\'è più nulla da aggiungere, ma quando non c\'è più nulla da togliere.', author: 'Antoine de Saint-Exupéry' },
  { content: 'Il successo è la somma di piccoli sforzi ripetuti giorno dopo giorno.', author: 'Robert Collier' },
  { content: 'Concentrati su dove vuoi andare, non su ciò che temi.', author: 'Tony Robbins' },
  { content: 'Nel mezzo della difficoltà si trova l\'opportunità.', author: 'Albert Einstein' },
  { content: 'Meglio fatto che perfetto.', author: 'Sheryl Sandberg' },
  { content: 'Il primo passo non ti porta dove vuoi, ma ti toglie da dove sei.', author: 'Anonimo' },
  { content: 'La disciplina è il ponte tra gli obiettivi e i risultati.', author: 'Jim Rohn' },
];

// Una citazione per giorno: resta la stessa fino a mezzanotte.
function getQuoteOfTheDay(date = new Date()) {
  const day = Math.floor(new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime() / 86400000);
  return QUOTES[day % QUOTES.length];
}

module.exports = { getQuoteOfTheDay, QUOTES };
