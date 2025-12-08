FROM node:20-alpine

# Робоча директорія всередині контейнера
WORKDIR /usr/src/app

# Копіюємо тільки package*.json і ставимо залежності
COPY package*.json ./
RUN npm install

# Копіюємо весь проєкт у контейнер
COPY . .

# Порти всередині контейнера (HTTP + debug)
EXPOSE 3001 9229

# Запуск у режимі розробки (nodemon)
CMD ["npm", "run", "dev"]
