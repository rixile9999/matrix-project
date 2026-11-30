// Clock formatting that depends on the host timezone (kept out of core).
export const ymd = (d) => new Intl.DateTimeFormat('sv-SE').format(d); // local YYYY-MM-DD
export const localIso = (d) => {
	const p = (n) => String(n).padStart(2, '0'), off = -d.getTimezoneOffset(), a = Math.abs(off);
	return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}${off < 0 ? '-' : '+'}${p(Math.floor(a / 60))}:${p(a % 60)}`;
};
