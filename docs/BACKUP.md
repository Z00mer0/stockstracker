# Kopia zapasowa bazy

Workflow `db-backup` (`.github/workflows/db-backup.yml`) co noc o 3:17 (zimą) robi
zrzut bazy `pg_dump -Fc`, szyfruje go (gpg, AES-256) i zapisuje jako artefakt
GitHub Actions na 30 dni. Repo jest publiczne, więc bez hasła kopia jest bezużyteczna.

## Jednorazowa konfiguracja

GitHub → repozytorium → **Settings → Secrets and variables → Actions → New repository secret**:

| Nazwa | Wartość |
|---|---|
| `BACKUP_DATABASE_URL` | adres bazy z Neon (Dashboard → Connection string), ten sam co `DATABASE_URL` na Renderze |
| `BACKUP_PASSPHRASE` | długie hasło (np. 6 losowych słów) — **zapisz je w menedżerze haseł**, bez niego kopii nie da się otworzyć |

Dopóki sekretów nie ma, nocny bieg kończy się na czerwono (błąd „KOPIA NIE POWSTAŁA”).

Potem **Actions → db-backup → Run workflow**, żeby sprawdzić od razu (zielony bieg i artefakt `db-backup-…`).

Po zapisaniu kopii ten sam bieg próbuje ją odtworzyć w pustej bazie na maszynie GitHuba
(krok „Próba odtworzenia”). Czerwony krok: kopia jest, ale nie da się z niej skorzystać.

## Odtworzenie

1. Actions → ostatni zielony bieg `db-backup` → pobierz artefakt i rozpakuj (`myfund-RRRR-MM-DD.dump.gpg`).
2. Odszyfruj:
   ```
   gpg --decrypt -o myfund.dump myfund-RRRR-MM-DD.dump.gpg
   ```
3. Odtwórz do **nowej, pustej** bazy (np. nowa gałąź/baza w Neon), nie na produkcję na ślepo:
   ```
   pg_restore --no-owner --no-privileges -d "postgresql://…/nowa_baza" myfund.dump
   ```
4. Sprawdź dane, potem przełącz `DATABASE_URL` na Renderze na nową bazę.
