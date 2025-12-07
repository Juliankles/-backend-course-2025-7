FROM node:20-alpine

# Робоча директорія всередині контейнера
WORKDIR /usr/src/app

# Спочатку тільки package*.json – щоб кешувався npm install
COPY package*.json ./

# Встановлюємо залежності (включно з nodemon і pg, dotenv тощо)
RUN npm install

# Копіюємо весь проєкт
COPY . .

# Порт, на якому слухає програма всередині контейнера
EXPOSE 3000 9229

# За замовчуванням будемо запускати через npm run dev (nodemon)
CMD ["npm", "run", "dev"]
