import { setHomophones } from './score.js';

export async function loadData() {
  const get = async url => {
    const r = await fetch(url, { cache: 'no-cache' });
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    return r.json();
  };
  const [sounds, content, homophones, talk, dialogues] = await Promise.all(['sounds', 'content', 'homophones', 'talk', 'dialogues'].map(f => get(`data/${f}.json`)));
  setHomophones(homophones);
  return { rows: sounds.rows, content, talk, dialogues };
}
