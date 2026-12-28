const env = require('./config/env');
const { createApp } = require('./app');

const { app } = createApp();

app.listen(env.port, () => {
  console.log(`Appointment Booking API listening on http://localhost:${env.port}`);
});
