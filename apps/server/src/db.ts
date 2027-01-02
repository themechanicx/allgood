import mongoose from 'mongoose';

export async function connectDb(mongoUrl: string): Promise<typeof mongoose> {
  return mongoose.connect(mongoUrl, {
    maxPoolSize: 30,
    minPoolSize: 2,
    serverSelectionTimeoutMS: 8_000,
    socketTimeoutMS: 30_000,
    maxIdleTimeMS: 60_000,
  });
}

export async function disconnectDb(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}
