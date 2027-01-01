-- K17: chipta (shaxsiy raqamli rasm) obuna shartlari bajarilgach yuboriladi
ALTER TABLE participants ADD COLUMN ticket_sent_at DATETIME(3) NULL;
-- avvalgi ishtirokchilar raqamini allaqachon olgan
UPDATE participants SET ticket_sent_at = created_at WHERE ticket_sent_at IS NULL;
