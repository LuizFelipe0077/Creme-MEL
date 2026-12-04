ALTER TABLE categories ADD COLUMN imageFrame TEXT CHECK (imageFrame IS NULL OR json_valid(imageFrame));
