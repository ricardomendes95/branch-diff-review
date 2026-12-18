// Guarda estado por (branch atual + base de comparação).
// "reviewed" guarda a assinatura +add/-del no momento da revisão: se o arquivo
// mudar depois, a assinatura muda e ele volta a "não revisado" — igual ao GitHub.
class Store {
  constructor(memento) { this.m = memento; }

  key(branch, base) { return `bdr:${branch}::${base}`; }

  data(branch, base) {
    return this.m.get(this.key(branch, base), { reviewed: {}, notes: {} });
  }

  async save(branch, base, data) {
    await this.m.update(this.key(branch, base), data);
  }

  isReviewed(branch, base, relPath, sig) {
    return this.data(branch, base).reviewed[relPath] === sig;
  }

  async setReviewed(branch, base, relPath, sig, reviewed) {
    const d = this.data(branch, base);
    if (reviewed) d.reviewed[relPath] = sig; else delete d.reviewed[relPath];
    await this.save(branch, base, d);
  }

  getNotes(branch, base, relPath) {
    return this.data(branch, base).notes[relPath] || [];
  }

  async addNote(branch, base, relPath, text) {
    const d = this.data(branch, base);
    (d.notes[relPath] = d.notes[relPath] || []).push(text);
    await this.save(branch, base, d);
  }

  async removeNote(branch, base, relPath, index) {
    const d = this.data(branch, base);
    if (d.notes[relPath]) {
      d.notes[relPath].splice(index, 1);
      if (!d.notes[relPath].length) delete d.notes[relPath];
    }
    await this.save(branch, base, d);
  }
}

module.exports = { Store };
