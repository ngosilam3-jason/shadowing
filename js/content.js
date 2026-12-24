import { setHomophones } from './score.js';

export async function loadData() {
  const get = async url => {
    const r = await fetch(url, { cache: 'no-cache' });
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    return r.json();
  };
  const [sounds, content, homophones, talk] = await Promise.all(['sounds', 'content', 'homophones', 'talk'].map(f => get(`data/${f}.json`)));
  setHomophones(homophones);
  return { rows: sounds.rows, content, talk };
}
