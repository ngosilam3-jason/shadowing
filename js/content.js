export async function loadData() {
  const get = async url => {
    const r = await fetch(url, { cache: 'no-cache' });
    if (!r.ok) throw new Error(`${url}: ${r.status}`);
    return r.json();
  };
  const [sounds, content] = await Promise.all([get('data/sounds.json'), get('data/content.json')]);
  return { rows: sounds.rows, content };
}
