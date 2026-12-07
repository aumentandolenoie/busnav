'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const Comuni=require('../comuni.js');
// Two square comuni: a city with quarters and a village, and a comune with a frazione.
const sq=(s,w,n,e)=>[[s,w],[s,e],[n,e],[n,w],[s,w]];
const data={comuni:[
 {n:'Padova',b:[45.38,11.84,45.44,11.92],r:[sq(45.38,11.84,45.44,11.92)],l:[
  {n:'Padova',k:'city',p:[45.407,11.876]},{n:'Arcella',k:'suburb',p:[45.425,11.885]},{n:'Camin',k:'village',p:[45.390,11.910]}]},
 {n:'Selvazzano Dentro',b:[45.36,11.76,45.38,11.84],r:[sq(45.36,11.76,45.38,11.84)],l:[
  {n:'Selvazzano Dentro',k:'village',p:[45.370,11.780]},{n:'Tencarola',k:'suburb',p:[45.372,11.825]}]},
 {n:'Abano Terme',b:[45.34,11.76,45.36,11.84],r:[sq(45.34,11.76,45.36,11.84)]},
]};
test('stops by frazione inside the comune, the city stays one place',()=>{
 assert.deepEqual(Comuni.placeOf(data,45.425,11.886),{town:'Padova',comune:'Padova'},'quarters of a city are Padova');
 assert.deepEqual(Comuni.placeOf(data,45.391,11.909),{town:'Camin',comune:'Padova'},'a village of the city is its own place');
 assert.deepEqual(Comuni.placeOf(data,45.3725,11.826),{town:'Tencarola',comune:'Selvazzano Dentro'});
 assert.deepEqual(Comuni.placeOf(data,45.371,11.781),{town:'Selvazzano Dentro',comune:'Selvazzano Dentro'});
 assert.deepEqual(Comuni.placeOf(data,45.371,11.80),{town:'Selvazzano Dentro',comune:'Selvazzano Dentro'},'far from the frazione');
 assert.deepEqual(Comuni.placeOf(data,45.35,11.80),{town:'Abano Terme',comune:'Abano Terme'},'no localities: the comune');
 assert.equal(Comuni.placeOf(data,46,12),null);
});
test('groups, labels and the places a line passes through',()=>{
 const stops=[[45.41,11.87],[45.425,11.886],[45.3725,11.826],[45.3723,11.827],[45.371,11.781],[45.35,11.80],[46,12]].map(([lat,lng],i)=>({name:'S'+i,lat,lng}));
 const g=Comuni.groups(data,stops);
 assert.deepEqual(g.map(x=>[x.town,x.stops.length]),[['Padova',2],['Tencarola',2],['Selvazzano Dentro',1],['Abano Terme',2]]);
 assert.deepEqual(Comuni.places(g),['Padova','Tencarola','Selvazzano Dentro','Abano Terme']);
 assert.equal(Comuni.towns(data,stops)[2],'Tencarola · Selvazzano Dentro');
 assert.equal(Comuni.towns(data,stops)[0],'Padova');
});
