RallyRank V1.78 • Apply over V1.77

1. Run supabase/upgrade-v1.78.txt in the Supabase SQL Editor. Installing these functions does not change any ratings.
2. Upload the contents of github-pages to the existing site folder. Keep your config.js and all other existing files.
3. Refresh the website and verify V1.78 in the footer.

Admin → Players
Rank up goes to the minimum MMR of the next tier. Rank down goes to the maximum of the previous tier. Challenger remains automatic for the top 10 eligible players with at least 18 games. The controls adjust their underlying MMR tier.
Reset ratings above 1,200 affects all profiles above 1,200 even when searching. It preserves lower ratings, wins, losses and history. Confirm each action. The reset cannot be undone.
End a live round before resetting or changing an active player's MMR. Regenerate unpublished teams after rating changes.

Sideline
With 6v6 assigned positions enabled, waiting teams show assigned roles and substitute openings. Live courts and public display follow Show assigned positions. Other formats remain unchanged.
