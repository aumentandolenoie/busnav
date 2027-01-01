/* LineaPilot · testi, colori, misure, indirizzi e tempi in un solo file, uguale per iPhone,
   Android e web. Arriva con gli aggiornamenti automatici: cambiarlo non richiede una nuova
   installazione.

   `screen` describes the drive screen: the page sends it to the native screens (ScreenSpec.swift
   and ScreenSpec.java), which only draw it; the web drive screen reads the same values. What is
   missing or not valid keeps the value written in the app.
   Not here on purpose: the sentences of the voice and the distances at which they are said. They
   belong to the guide (NativeNavigation, NavigationSession), which works also with the page closed. */
(function(root){
 'use strict';
 const MAIN='https://raw.githubusercontent.com/aumentandolenoie/busnav/main/';
 const config={
  links:{
   gtfs:'https://proxy.busone.app/biv/gtfs.zip',
   data:MAIN,
   dataList:'https://api.github.com/repos/aumentandolenoie/busnav/git/trees/',
   versions:MAIN+'app-versions.json',
   releases:'https://api.github.com/repos/aumentandolenoie/busnav/releases?per_page=40',
   status:[MAIN+'app-status.json','https://busnav-jet.vercel.app/app-status.json'],
   bacheca:'https://bachecabiv.fsbusitalia.com/Mobile/Servizio',
   places:'https://nominatim.openstreetmap.org/search'
  },
  // minutes
  every:{data:20,versions:10,status:60,bacheca:10,noticePause:360},
  offline:{blockDays:30,noticeDays:25},
  notices:{
   shifts:{title:'I turni nell’app non corrispondono a quelli assegnati',text:'Avvia solo corse singole e attieniti a quello che viene comunicato nella Bacheca.'},
   closed:{title:'LineaPilot non è più disponibile',text:'Il servizio è stato chiuso. Grazie per averlo usato.'},
   update:{title:'Aggiorna LineaPilot',text:'Questa versione non è più utilizzabile. Installa l’ultima versione per continuare.'}
  },
  screen:{
   texts:{
    'drive.wait':'Attesa GPS','drive.follow':'Segui il percorso ufficiale','drive.noTurns':'Manovre stradali non disponibili',
    'drive.suspended':'Annunci sospesi','drive.offRoute':'Fuori dal percorso ufficiale','drive.checkGps':'Verifica posizione GPS',
    'drive.followGpx':'Segui il GPX ufficiale','drive.noGuidance':'Manovre non disponibili qui: segui il GPX ufficiale','drive.uncovered':'Tratto non coperto',
    'drive.nextStop':'PROSSIMA FERMATA','drive.onlyGpx':'Solo percorso GPX','drive.terminus':'Capolinea raggiunto','drive.toEnd':'al termine',
    'drive.ready':'GPX ufficiale · GPS in primo piano','drive.stopOnMap':'Fermata sulla mappa · tocca la freccia per tornare alla tua posizione',
    'drive.end':'Termina corsa','end.title':'Terminare la corsa?','end.text':'La navigazione si chiude e torni alle linee.','end.no':'Continua la guida',
    'pins.title':'Avvisa i passeggeri','pins.done':'Fatto','pick.title':'Tocca il punto sulla mappa','pick.cancel':'Annulla',
    'stops.title':'Fermate','stops.foot':'Tocca la campanella per farti avvisare a quella fermata','close':'Chiudi',
    'where.title':'Dove va il passeggero?','where.search':'Hotel, via, fermata…','where.back':'Torna alla ricerca',
    'where.error':'La ricerca non risponde','where.retry':'Riprova tra qualche secondo','where.pinned':'Avviso acceso',
    'tickets.title':'Biglietto a bordo','tickets.line':'Linea','tickets.from':'Salita','tickets.to':'Discesa',
    'tickets.note':'Prezzi a bordo, corsa semplice · polimetriche Busitalia 10/2024',
    'tickets.chooseLine':'Scegli la linea della polimetrica','tickets.chooseFrom':'Scegli la salita','tickets.chooseTo':'Scegli la discesa'
   },
   // day, night
   colors:{
    top:['#0f172a','#000000'],event:['#ff8c00','#c76d00'],main:['#0b63f6','#2563eb'],
    late:['#c81e1e','#f87171'],early:['#bf5000','#fbab3c'],onTime:['#15803d','#4ade80']
   },
   // size of the letters
   sizes:{distance:40,instruction:21,event:16,stopName:24,stopDistance:20,stopTime:14,status:13},
   // any of: status, speed, limit, event, routeInfo, stopTime
   hidden:[],
   // The big buttons, in this order (2 to 5). Known: stops, repeat, tickets, where. Any other id
   // is a new one: its tap comes back to the page (LineaDrive in avvio.js).
   buttons:[
    {id:'stops',text:'Fermate',label:'Elenco fermate',icon:{ios:'list.bullet',android:'list'}},
    {id:'repeat',text:'Ripeti',label:'Ripeti indicazione',icon:{ios:'arrow.counterclockwise',android:'repeat'},main:true},
    {id:'tickets',text:'Biglietti',label:'Calcola biglietto a bordo',icon:{ios:'ticket',android:'ticket'}},
    {id:'where',text:'Dove va?',label:'Dove va il passeggero?',icon:{ios:'mappin.and.ellipse',android:'pin'}}
   ]
  }
 };
 config.text=key=>config.screen.texts[key]??'';
 if(typeof module!=='undefined'&&module.exports)module.exports=config;
 root.LineaConfig=config;
})(typeof globalThis!=='undefined'?globalThis:this);
