-- Give every platform a rotation from day one. Only update museum entries.
UPDATE finds SET featured=1
WHERE collector='museum' AND status='published' AND featured=0 AND id IN (
  'collection-tw-01','collection-tw-02','collection-tw-04',
  'collection-rd-01','collection-rd-02','collection-rd-03',
  'collection-ig-01','collection-ig-03','collection-ig-04','collection-ig-05',
  'collection-yt-01','collection-yt-02','collection-yt-05',
  'collection-tt-01','collection-tt-02','collection-tt-03','collection-tt-09',
  'collection-se-01','collection-se-02','collection-se-04','collection-se-05'
);
CREATE INDEX daily_picks ON finds(platform,id)
WHERE status='published' AND featured>0;
