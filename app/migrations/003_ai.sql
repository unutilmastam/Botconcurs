-- K9: AI (Gemini) bilan BARFF mahsulotini aniqlash natijasi
ALTER TABLE participants
  ADD COLUMN ai_verdict VARCHAR(10) NULL,
  ADD COLUMN ai_confidence DECIMAL(4,3) NULL,
  ADD COLUMN ai_reason VARCHAR(200) NULL;
