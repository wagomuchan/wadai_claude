//話題を足したら実行 node tools/make_json.js
//サーバーが読む用
const fs=require("fs");
const path=require("path");

const dir=path.join(__dirname,"..","data");
const files=["topics-a","topics-b","topics-c","topics-d","topics-s","kids-a","kids-b","kids-c","kids-d"];
const src=files.map(f => fs.readFileSync(path.join(dir,f+".js"),"utf8")).join("\n");
const [topics,kids]=new Function("const TOPICS=[],KIDS={};"+src+"\nreturn [TOPICS,KIDS];")();

const out=[];
for(const t of topics){
    const o={id:t.id,text:t.text,tag:t.tags[0],mood:t.mood,rel:t.rel};
    out.push(o);
    (kids[t.id] || []).forEach((text,k) => {
        out.push({...o,id:t.id+"-"+(k+1),text:text});
    });
}
fs.writeFileSync(path.join(dir,"all.json"),JSON.stringify(out));
console.log(out.length);
