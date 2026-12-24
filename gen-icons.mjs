import {readFileSync,writeFileSync} from 'node:fs';
import {Resvg} from '@resvg/resvg-js';
const ball=readFileSync('public/favicon.svg','utf8').trim();
function png(svg,size,name){
 const icon=new Resvg(svg,{fitTo:{mode:'width',value:size}});
 writeFileSync('public/'+name,icon.render().asPng());
}
png(ball,32,'favicon.png');
for(const size of [72,96,128,144,152,180,192,384,512]){
 const svg='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 180"><rect width="180" height="180" fill="#0b1427"/><path d="M0 139L180 9V42L0 172Z" fill="#162745"/>'+ball.replace('<svg ','<svg x="26" y="26" width="128" height="128" ')+'</svg>';
 png(svg,size,'icons/icon-'+size+'.png');
}
